import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { getDb, initDatabase } from './db/database.js';
import { toPrometheusText } from './lib/metrics.js';
import { logger } from './lib/logger.js';
import { brotliCompression } from './middleware/compression.js';
import {
  apiRateLimiter,
  apiTimeoutMiddleware,
  authenticateSession,
  idempotencyMiddleware,
  requestContextMiddleware,
} from './middleware/security.js';
import authRoutes from './routes/auth.js';
import songsRoutes from './routes/songs.js';
import playlistsRoutes from './routes/playlists.js';
import downloadsRoutes from './routes/downloads.js';
import adminRoutes from './routes/admin.js';

export async function createApp({ dbPath } = {}) {
  await initDatabase(dbPath);

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
        },
      },
    })
  );

  app.use(brotliCompression());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(requestContextMiddleware);
  app.use(authenticateSession);

  // Health & readiness probes for load balancer + automated rollbacks
  app.get('/health', (req, res) => {
    res.json({ status: 'ok', uptimeSec: Math.round(process.uptime()) });
  });

  app.get('/ready', (req, res) => {
    try {
      getDb().prepare('SELECT 1').get();
      res.json({ status: 'ready' });
    } catch (err) {
      res.status(503).json({ status: 'not_ready', error: err.message });
    }
  });

  app.get('/metrics', (req, res) => {
    res.setHeader('Content-Type', 'text/plain; version=0.0.4');
    res.send(toPrometheusText());
  });

  // API middleware: rate limiting, timeouts, idempotency
  app.use('/api', apiRateLimiter);
  app.use('/api', apiTimeoutMiddleware(config.apiTimeoutMs));
  app.use('/api', idempotencyMiddleware(getDb));

  app.use('/api/auth', authRoutes);
  app.use('/api/songs', songsRoutes);
  app.use('/api/playlists', playlistsRoutes);
  app.use('/api/downloads', downloadsRoutes);
  app.use('/api/admin', adminRoutes);

  // Static WebP covers with long cache + frontend assets
  const publicDir = path.resolve('public');
  app.use(
    '/assets/covers',
    express.static(path.join(publicDir, 'assets/covers'), {
      maxAge: '7d',
      immutable: true,
    })
  );
  app.use(express.static(publicDir));

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      return res.status(404).json({ error: 'API route not found' });
    }
    return res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use((err, req, res, next) => {
    logger.error({ requestId: req.id, err: err.message }, 'Unhandled server error');
    if (res.headersSent) return next(err);
    return res.status(500).json({ error: 'Internal Server Error', requestId: req.id });
  });

  return app;
}
