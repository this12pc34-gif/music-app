import cluster from 'node:cluster';
import os from 'node:os';
import { logger } from './lib/logger.js';

const workers = Math.max(2, Math.min(os.cpus().length, 4));

if (cluster.isPrimary) {
  logger.info({ workers }, 'Starting Live Music Moment cluster primary');
  for (let i = 0; i < workers; i += 1) {
    cluster.fork();
  }
  cluster.on('exit', (worker, code) => {
    logger.warn({ pid: worker.process.pid, code }, 'Worker exited, spawning replacement');
    cluster.fork();
  });
} else {
  await import('./server.js');
}
