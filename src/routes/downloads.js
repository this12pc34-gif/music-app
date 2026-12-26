import express from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { jobQueue } from '../lib/queue.js';
import { requireRole } from '../middleware/security.js';

const router = express.Router();

const downloadSchema = z.object({
  songId: z.number().int().positive(),
});

// Register heavy background job handler for offline audio packaging
jobQueue.register('prepare-offline-audio', async ({ userId, songId }, onProgress) => {
  onProgress(50);
  await new Promise((r) => setTimeout(r, 40));
  const db = getDb();
  db.prepare("UPDATE downloads SET status = 'ready' WHERE user_id = ? AND song_id = ?").run(
    userId,
    songId
  );
  onProgress(100);
  return { userId, songId, codec: 'opus-webp-bundle', ready: true };
});

router.get('/', requireRole('listener', 'admin'), (req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT d.id, d.job_id, d.status, d.created_at,
              s.id AS song_id, s.title, s.artist, s.language, s.duration_sec, s.cover_url, s.mood
       FROM downloads d
       INNER JOIN songs s ON s.id = d.song_id
       WHERE d.user_id = ?
       ORDER BY d.id DESC`
    )
    .all(req.user.id);

  return res.json({ data: rows });
});

router.post('/', requireRole('listener', 'admin'), (req, res) => {
  const parsed = downloadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Valid songId required' });
  }

  const db = getDb();
  const song = db.prepare('SELECT id, title FROM songs WHERE id = ?').get(parsed.data.songId);
  if (!song) {
    return res.status(404).json({ error: 'Song not found' });
  }

  const job = jobQueue.enqueue('prepare-offline-audio', {
    userId: req.user.id,
    songId: song.id,
  });

  db.prepare(
    `INSERT INTO downloads (user_id, song_id, job_id, status)
     VALUES (?, ?, ?, 'processing')
     ON CONFLICT(user_id, song_id) DO UPDATE SET job_id = excluded.job_id, status = 'processing'`
  ).run(req.user.id, song.id, job.id);

  return res.status(202).json({
    queued: true,
    jobId: job.id,
    songId: song.id,
    status: 'processing',
  });
});

router.get('/jobs/:jobId', requireRole('listener', 'admin'), (req, res) => {
  const job = jobQueue.getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }
  return res.json({ job });
});

router.delete('/:songId', requireRole('listener', 'admin'), (req, res) => {
  const songId = Number.parseInt(req.params.songId, 10);
  if (!Number.isInteger(songId) || songId <= 0) {
    return res.status(400).json({ error: 'Invalid songId' });
  }

  const db = getDb();
  db.prepare('DELETE FROM downloads WHERE user_id = ? AND song_id = ?').run(req.user.id, songId);
  return res.json({ deleted: true, songId });
});

export default router;
