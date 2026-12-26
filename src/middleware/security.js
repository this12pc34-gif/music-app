import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';
import { recordLatency } from '../lib/metrics.js';
import { tracer } from '../lib/telemetry.js';
import { SpanStatusCode } from '@opentelemetry/api';

export function requestContextMiddleware(req, res, next) {
  const requestId = req.headers['x-request-id'] || crypto.randomUUID();
  req.id = requestId;
  res.setHeader('X-Request-Id', requestId);

  const start = process.hrtime.bigint();
  const span = tracer.startSpan(`HTTP ${req.method} ${req.path}`, {
    attributes: {
      'http.method': req.method,
      'http.target': req.path,
      'request.id': requestId,
    },
  });

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    const routeKey = `${req.method} ${req.route?.path || req.path}`;
    recordLatency(routeKey, durationMs, res.statusCode);

    span.setAttribute('http.status_code', res.statusCode);
    span.setStatus({ code: res.statusCode >= 500 ? SpanStatusCode.ERROR : SpanStatusCode.OK });
    span.end();

    logger.info(
      {
        requestId,
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
        userId: req.user?.id || null,
        role: req.user?.role || 'anonymous',
      },
      'request completed'
    );
  });

  next();
}

export function apiTimeoutMiddleware(timeoutMs = config.apiTimeoutMs) {
  return (req, res, next) => {
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        logger.warn({ requestId: req.id, path: req.originalUrl, timeoutMs }, 'API request timed out');
        res.status(504).json({
          error: 'Gateway Timeout',
          message: `Request exceeded ${timeoutMs}ms limit`,
          requestId: req.id,
        });
      }
    }, timeoutMs);

    res.on('finish', () => clearTimeout(timer));
    res.on('close', () => clearTimeout(timer));
    next();
  };
}

export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: config.env === 'test' ? 1000 : 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please slow down.' },
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.env === 'test' ? 100 : 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Try again later.' },
});

export function authenticateSession(req, res, next) {
  const token = req.cookies?.[config.cookieName];
  if (!token) {
    req.user = null;
    return next();
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    req.user = {
      id: payload.sub,
      email: payload.email,
      displayName: payload.displayName,
      role: payload.role,
    };
  } catch {
    req.user = null;
  }
  next();
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Forbidden',
        message: `Requires one of roles: ${allowedRoles.join(', ')}`,
      });
    }
    next();
  };
}

export function idempotencyMiddleware(getDbFn) {
  return (req, res, next) => {
    if (req.method !== 'POST') return next();
    const key = req.headers['idempotency-key'];
    if (!key || typeof key !== 'string') return next();

    const cleanKey = key.trim().slice(0, 128);
    if (!cleanKey) return next();

    const userScope = String(req.user?.id || req.ip || 'anon');
    const db = getDbFn();
    const existing = db
      .prepare('SELECT status_code, response_body FROM idempotency_keys WHERE key = ? AND user_scope = ? AND path = ?')
      .get(cleanKey, userScope, req.originalUrl);

    if (existing) {
      res.setHeader('X-Idempotency-Replayed', 'true');
      return res.status(existing.status_code).json(JSON.parse(existing.response_body));
    }

    const origJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        try {
          db.prepare(
            'INSERT OR IGNORE INTO idempotency_keys (key, user_scope, method, path, status_code, response_body) VALUES (?, ?, ?, ?, ?, ?)'
          ).run(cleanKey, userScope, req.method, req.originalUrl, res.statusCode, JSON.stringify(body));
        } catch {
          // Ignore duplicate race
        }
      }
      return origJson(body);
    };

    next();
  };
}
