import express from 'express';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config.js';
import { getDb } from '../db/database.js';
import { authRateLimiter } from '../middleware/security.js';
import { withSpan } from '../lib/telemetry.js';

const router = express.Router();

const registerSchema = z.object({
  email: z.string().email().max(120),
  displayName: z.string().trim().min(2).max(60),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(1).max(128),
});

function issueSessionCookie(res, user) {
  const token = jwt.sign(
    {
      sub: user.id,
      email: user.email,
      displayName: user.display_name || user.displayName,
      role: user.role,
    },
    config.jwtSecret,
    { expiresIn: '7d' }
  );

  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

router.post('/register', authRateLimiter, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
  }

  const { email, displayName, password } = parsed.data;
  const normalizedEmail = email.toLowerCase();
  const db = getDb();

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (existing) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  const passwordHash = await withSpan('auth.argon2id.hash', {}, () =>
    argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    })
  );

  const info = db
    .prepare('INSERT INTO users (email, display_name, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(normalizedEmail, displayName, passwordHash, 'listener');

  const user = {
    id: Number(info.lastInsertRowid),
    email: normalizedEmail,
    display_name: displayName,
    role: 'listener',
  };

  issueSessionCookie(res, user);
  return res.status(201).json({
    user: { id: user.id, email: user.email, displayName: user.display_name, role: user.role },
  });
});

router.post('/login', authRateLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid credentials format' });
  }

  const { email, password } = parsed.data;
  const db = getDb();
  const user = db
    .prepare('SELECT id, email, display_name, password_hash, role FROM users WHERE email = ?')
    .get(email.toLowerCase());

  if (!user) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const valid = await withSpan('auth.argon2id.verify', {}, () =>
    argon2.verify(user.password_hash, password)
  );
  if (!valid) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  issueSessionCookie(res, user);
  return res.json({
    user: { id: user.id, email: user.email, displayName: user.display_name, role: user.role },
  });
});

router.post('/guest', authRateLimiter, (req, res) => {
  const guestUser = {
    id: 0,
    email: 'guest@livemusicmoment.app',
    displayName: 'Guest Listener',
    role: 'guest',
  };
  issueSessionCookie(res, guestUser);
  return res.json({ user: guestUser });
});

router.post('/logout', (req, res) => {
  res.clearCookie(config.cookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    path: '/',
  });
  return res.json({ ok: true });
});

router.get('/me', (req, res) => {
  return res.json({ user: req.user || null });
});

export default router;
