import { config } from './config.js';
import { createApp } from './app.js';
import { cache } from './lib/cache.js';
import { logger } from './lib/logger.js';

const app = await createApp();

const server = app.listen(config.port, config.host, () => {
  logger.info(
    { host: config.host, port: config.port, env: config.env },
    `Live Music Moment listening on http://${config.host}:${config.port}`
  );
});

async function shutdown(signal) {
  logger.info({ signal }, 'Graceful shutdown initiated');
  server.close(async () => {
    await cache.close();
    logger.info('HTTP server and cache closed');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
