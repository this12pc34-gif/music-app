import fs from 'node:fs';
import express from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { getDb } from '../db/database.js';
import { cache } from '../lib/cache.js';
import { lyricsBreaker } from '../lib/circuitBreaker.js';
import { requireRole } from '../middleware/security.js';
import { withSpan } from '../lib/telemetry.js';
import { findLocalMp3Path, synthesizeTrackWav } from '../lib/audio.js';

const router = express.Router();

const createSongSchema = z.object({
  title: z.string().trim().min(1).max(120),
  artist: z.string().trim().min(1).max(120),
  language: z.enum(['Hindi', 'Indipop', 'Punjabi', 'Bhojpuri', 'Haryanvi', 'Tamil', 'English']),
  durationSec: z.number().int().min(30).max(1200).default(210),
  mood: z.string().trim().min(1).max(40).default('Chill'),
});

const COVER_BY_LANGUAGE = {
  Hindi: '/assets/covers/hindi-soul.webp',
  Indipop: '/assets/covers/hindi-soul.webp',
  Punjabi: '/assets/covers/punjabi-night.webp',
  Bhojpuri: '/assets/covers/folk-rhythm.webp',
  Haryanvi: '/assets/covers/folk-rhythm.webp',
  Tamil: '/assets/covers/folk-rhythm.webp',
  English: '/assets/covers/acoustic-english.webp',
};

router.get('/', async (req, res) => {
  const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(24, Math.max(1, Number.parseInt(String(req.query.limit || '6'), 10) || 6));
  const q = String(req.query.q || '').trim().slice(0, 80);
  const language = String(req.query.language || '').trim().slice(0, 30);

  const cacheKey = `songs:p${page}:l${limit}:q=${q.toLowerCase()}:lang=${language.toLowerCase()}`;
  const cached = await withSpan('cache.get', { key: cacheKey }, () => cache.get(cacheKey));
  if (cached) {
    res.setHeader('X-Cache', 'HIT');
    return res.json(cached);
  }

  const result = await withSpan('db.songs.list', { page, limit, q, language }, async () => {
    const db = getDb();
    const conditions = [];
    const params = [];

    if (q) {
      conditions.push('(s.title LIKE ? OR s.artist LIKE ? OR s.language LIKE ? OR s.mood LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    if (language && language !== 'All') {
      conditions.push('s.language = ?');
      params.push(language);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (page - 1) * limit;

    // Single parameterized query with COUNT(*) OVER() — zero N+1 queries
    const rows = db
      .prepare(
        `SELECT s.id, s.title, s.artist, s.language, s.duration_sec, s.cover_url, s.bpm, s.mood,
                COUNT(*) OVER() AS total_count
         FROM songs s
         ${whereClause}
         ORDER BY s.id ASC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    const total = rows.length > 0 ? rows[0].total_count : 0;
    const totalPages = Math.max(1, Math.ceil(total / limit));

    return {
      data: rows.map(({ total_count, ...song }) => song),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  });

  await cache.set(cacheKey, result, 45);
  res.setHeader('X-Cache', 'MISS');
  return res.json(result);
});

router.get('/:id/stream', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid song id' });
  }

  const db = getDb();
  const song = db.prepare('SELECT id, title, bpm FROM songs WHERE id = ?').get(id);
  if (!song) {
    return res.status(404).json({ error: 'Song not found' });
  }

  const mp3Path = findLocalMp3Path(song.id);
  const range = req.headers.range;
  const safeName = song.title.replace(/[^a-z0-9-_]+/gi, '_');

  if (mp3Path) {
    const stat = fs.statSync(mp3Path);
    const total = stat.size;
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Accept-Ranges', 'bytes');
    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.mp3"`);
    }

    if (range) {
      const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
      const start = Number.parseInt(startStr, 10) || 0;
      const end = endStr ? Math.min(total - 1, Number.parseInt(endStr, 10)) : total - 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', end - start + 1);
      return fs.createReadStream(mp3Path, { start, end }).pipe(res);
    }

    res.setHeader('Content-Length', total);
    return fs.createReadStream(mp3Path).pipe(res);
  }

  const wav = synthesizeTrackWav(song.id, song.bpm);
  const total = wav.length;
  res.setHeader('Content-Type', 'audio/wav');
  res.setHeader('Accept-Ranges', 'bytes');
  if (req.query.download === '1') {
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.wav"`);
  }

  if (range) {
    const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
    const start = Number.parseInt(startStr, 10) || 0;
    const end = endStr ? Math.min(total - 1, Number.parseInt(endStr, 10)) : total - 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
    res.setHeader('Content-Length', end - start + 1);
    return res.end(wav.subarray(start, end + 1));
  }

  res.setHeader('Content-Length', total);
  return res.end(wav);
});

router.get('/:id/lyrics', async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid song id' });
  }

  const db = getDb();
  const song = db.prepare('SELECT id, title, artist, language FROM songs WHERE id = ?').get(id);
  if (!song) {
    return res.status(404).json({ error: 'Song not found' });
  }

  // Uses server-side API key + Circuit Breaker + outbound timeout
  const payload = await lyricsBreaker.execute(
    async () => {
      if (req.query.simulateFailure === '1') {
        throw new Error('Upstream lyrics provider returned 503');
      }
      if (config.externalLyricsApiUrl) {
        const resp = await fetch(`${config.externalLyricsApiUrl}?title=${encodeURIComponent(song.title)}`, {
          headers: { Authorization: `Bearer ${config.externalLyricsApiKey}` },
          signal: AbortSignal.timeout(config.outboundTimeoutMs),
        });
        if (!resp.ok) throw new Error(`Lyrics upstream HTTP ${resp.status}`);
        return resp.json();
      }
      return {
        source: 'live-music-moment-server-proxy',
        circuitState: lyricsBreaker.state,
        lines: [
          `♪ ${song.title} — ${song.artist}`,
          `Language: ${song.language} • Studio Master`,
          'Suno dil ke sur, feel every beat in real time.',
          'Server-side API key & circuit breaker protected.',
        ],
      };
    },
    (err) => ({
      source: 'circuit-breaker-fallback',
      circuitState: lyricsBreaker.state,
      degraded: true,
      reason: err.message,
      lines: [
        `♪ ${song.title} — ${song.artist}`,
        'Lyrics temporarily in fallback mode while upstream recovers.',
      ],
    })
  );

  return res.json(payload);
});

router.post('/', requireRole('admin'), async (req, res) => {
  const parsed = createSongSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid song payload', details: parsed.error.flatten() });
  }

  const { title, artist, language, durationSec, mood } = parsed.data;
  const coverUrl = COVER_BY_LANGUAGE[language] || '/assets/covers/hindi-soul.webp';
  const db = getDb();

  const info = db
    .prepare('INSERT INTO songs (title, artist, language, duration_sec, cover_url, mood) VALUES (?, ?, ?, ?, ?, ?)')
    .run(title, artist, language, durationSec, coverUrl, mood);

  await cache.invalidatePrefix('songs:');
  const created = db.prepare('SELECT * FROM songs WHERE id = ?').get(info.lastInsertRowid);
  return res.status(201).json({ song: created });
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid song id' });
  }

  const db = getDb();
  const info = db.prepare('DELETE FROM songs WHERE id = ?').run(id);
  if (info.changes === 0) {
    return res.status(404).json({ error: 'Song not found' });
  }

  await cache.invalidatePrefix('songs:');
  return res.json({ deleted: true, id });
});

export default router;
