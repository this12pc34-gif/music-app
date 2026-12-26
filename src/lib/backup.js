import fs from 'node:fs/promises';
import path from 'node:path';
import { backup } from 'node:sqlite';
import { config } from '../config.js';
import { logger } from './logger.js';

export async function runDatabaseBackup(db, { retentionCount = 7 } = {}) {
  await fs.mkdir(config.backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const targetPath = path.join(config.backupDir, `lmm-backup-${stamp}.db`);

  await backup(db, targetPath);

  // Rotate old backups beyond retentionCount
  const entries = (await fs.readdir(config.backupDir))
    .filter((f) => f.startsWith('lmm-backup-') && f.endsWith('.db'))
    .sort()
    .reverse();

  const removed = [];
  for (const oldFile of entries.slice(retentionCount)) {
    await fs.unlink(path.join(config.backupDir, oldFile)).catch(() => {});
    removed.push(oldFile);
  }

  const stat = await fs.stat(targetPath);
  logger.info({ targetPath, sizeBytes: stat.size, rotated: removed.length }, 'SQLite backup completed');

  return {
    file: path.basename(targetPath),
    sizeBytes: stat.size,
    retainedBackups: Math.min(entries.length, retentionCount),
    rotatedCount: removed.length,
    createdAt: new Date().toISOString(),
  };
}
