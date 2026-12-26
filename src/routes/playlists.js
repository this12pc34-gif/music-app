import express from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { requireRole } from '../middleware/security.js';
import { withSpan } from '../lib/telemetry.js';

const router = express.Router();

const createPlaylistSchema = z.object({
  name: z.string().trim().min(1).max(60),
});

const addSongSchema = z.object({
  songId: z.number().int().positive(),
});

router.get('/', requireRole('listener', 'admin'), async (req, res) => {
  const rows = await withSpan('db.playlists.list', { userId: req.user.id }, async () => {
    const db = getDb();
    // Single JOIN + GROUP_CONCAT query — eliminates N+1 queries
    return db
      .prepare(
        `SELECT p.id, p.name, p.created_at,
                COUNT(ps.song_id) AS song_count,
                GROUP_CONCAT(ps.song_id) AS song_ids
         FROM playlists p
         LEFT JOIN playlist_songs ps ON ps.playlist_id = p.id
         WHERE p.user_id = ?
         GROUP BY p.id
         ORDER BY p.id DESC`
      )
      .all(req.user.id);
  });

  const playlists = rows.map((r) => ({
    id: r.id,
    name: r.name,
    createdAt: r.created_at,
    songCount: r.song_count,
    songIds: r.song_ids ? String(r.song_ids).split(',').map(Number) : [],
  }));

  return res.json({ data: playlists });
});

router.post('/', requireRole('listener', 'admin'), (req, res) => {
  const parsed = createPlaylistSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Playlist name must be 1-60 characters' });
  }

  const db = getDb();
  const { name } = parsed.data;
  const existing = db
    .prepare('SELECT id FROM playlists WHERE user_id = ? AND name = ?')
    .get(req.user.id, name);

  if (existing) {
    return res.status(409).json({ error: 'Playlist already exists' });
  }

  const info = db
    .prepare('INSERT INTO playlists (user_id, name) VALUES (?, ?)')
    .run(req.user.id, name);

  return res.status(201).json({
    playlist: {
      id: Number(info.lastInsertRowid),
      name,
      songCount: 0,
      songIds: [],
    },
  });
});

router.post('/:id/songs', requireRole('listener', 'admin'), (req, res) => {
  const playlistId = Number.parseInt(req.params.id, 10);
  const parsed = addSongSchema.safeParse(req.body);
  if (!Number.isInteger(playlistId) || !parsed.success) {
    return res.status(400).json({ error: 'Invalid playlist or song ID' });
  }

  const db = getDb();
  const owned = db
    .prepare('SELECT id FROM playlists WHERE id = ? AND user_id = ?')
    .get(playlistId, req.user.id);
  if (!owned) {
    return res.status(404).json({ error: 'Playlist not found' });
  }

  db.prepare('INSERT OR IGNORE INTO playlist_songs (playlist_id, song_id) VALUES (?, ?)').run(
    playlistId,
    parsed.data.songId
  );

  return res.status(201).json({ ok: true, playlistId, songId: parsed.data.songId });
});

router.delete('/:id', requireRole('listener', 'admin'), (req, res) => {
  const playlistId = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(playlistId) || playlistId <= 0) {
    return res.status(400).json({ error: 'Invalid playlist id' });
  }

  const db = getDb();
  const info = db
    .prepare('DELETE FROM playlists WHERE id = ? AND user_id = ?')
    .run(playlistId, req.user.id);

  if (info.changes === 0) {
    return res.status(404).json({ error: 'Playlist not found' });
  }
  return res.json({ deleted: true, id: playlistId });
});

export default router;
