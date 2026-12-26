import path from 'node:path';

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',

  // Kept strictly on the server; never serialized to client
  jwtSecret: process.env.JWT_SECRET || 'dev-only-change-in-production-lmm-secret-key-2026',
  externalLyricsApiKey: process.env.EXTERNAL_LYRICS_API_KEY || 'server-side-lyrics-api-key-lmm',
  externalLyricsApiUrl: process.env.EXTERNAL_LYRICS_API_URL || '',

  dbPath: process.env.DB_PATH || path.resolve('data/live-music-moment.db'),
  backupDir: process.env.BACKUP_DIR || path.resolve('backups'),
  redisUrl: process.env.REDIS_URL || '',

  apiTimeoutMs: Number(process.env.API_TIMEOUT_MS || 5000),
  outboundTimeoutMs: Number(process.env.OUTBOUND_TIMEOUT_MS || 3000),
  cookieName: 'lmm_session',
};
