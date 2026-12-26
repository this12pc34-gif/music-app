import Redis from 'ioredis';
import { config } from '../config.js';
import { logger } from './logger.js';

class CacheManager {
  constructor() {
    this.memory = new Map();
    this.hits = 0;
    this.misses = 0;
    this.redis = null;
    this.backend = 'memory-fallback';

    if (config.redisUrl) {
      try {
        this.redis = new Redis(config.redisUrl, {
          maxRetriesPerRequest: 1,
          enableReadyCheck: true,
          lazyConnect: true,
        });
        this.redis.on('ready', () => {
          this.backend = 'redis';
          logger.info({ backend: 'redis' }, 'Redis cache connected');
        });
        this.redis.on('error', (err) => {
          this.backend = 'memory-fallback';
          logger.warn({ err: err.message }, 'Redis unavailable, using in-memory cache fallback');
        });
        this.redis.connect().catch(() => {});
      } catch {
        this.redis = null;
      }
    }
  }

  async get(key) {
    if (this.redis && this.backend === 'redis') {
      try {
        const val = await this.redis.get(key);
        if (val !== null) {
          this.hits += 1;
          return JSON.parse(val);
        }
        this.misses += 1;
        return null;
      } catch {
        // Fall through to memory cache
      }
    }

    const entry = this.memory.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.memory.delete(key);
      this.misses += 1;
      return null;
    }
    this.hits += 1;
    return entry.value;
  }

  async set(key, value, ttlSeconds = 60) {
    if (this.redis && this.backend === 'redis') {
      try {
        await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
        return;
      } catch {
        // Fall through to memory cache
      }
    }

    this.memory.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async invalidatePrefix(prefix) {
    if (this.redis && this.backend === 'redis') {
      try {
        const keys = await this.redis.keys(`${prefix}*`);
        if (keys.length > 0) await this.redis.del(...keys);
      } catch {
        // Ignore
      }
    }

    for (const k of this.memory.keys()) {
      if (k.startsWith(prefix)) this.memory.delete(k);
    }
  }

  getStats() {
    const total = this.hits + this.misses;
    return {
      backend: this.backend,
      hits: this.hits,
      misses: this.misses,
      hitRate: total === 0 ? 0 : Number(((this.hits / total) * 100).toFixed(1)),
      keys: this.memory.size,
    };
  }

  async close() {
    if (this.redis) {
      await this.redis.quit().catch(() => {});
    }
  }
}

export const cache = new CacheManager();
