import express from 'express';
import { getDb } from '../db/database.js';
import { cache } from '../lib/cache.js';
import { lyricsBreaker } from '../lib/circuitBreaker.js';
import { getLatencySummary } from '../lib/metrics.js';
import { jobQueue } from '../lib/queue.js';
import { getRecentSpans } from '../lib/telemetry.js';
import { runDatabaseBackup } from '../lib/backup.js';
import { requireRole } from '../middleware/security.js';

const router = express.Router();

router.get('/metrics', requireRole('admin'), (req, res) => {
  return res.json({
    latency: getLatencySummary(),
    cache: cache.getStats(),
    circuitBreaker: lyricsBreaker.getStatus(),
    queue: jobQueue.getStats(),
    recentTraces: getRecentSpans(10),
    uptimeSec: Math.round(process.uptime()),
  });
});

router.post('/backup', requireRole('admin'), async (req, res) => {
  const db = getDb();
  const result = await runDatabaseBackup(db);
  return res.status(201).json({ backup: result });
});

export default router;
