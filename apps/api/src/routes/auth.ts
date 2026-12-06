import { Hono } from 'hono';
import { z } from 'zod';
import type { Bindings, PublicUser, UserRow, Variables } from '../types';
import {
  clearSessionCookie,
  createSession,
  destroySession,
  getCurrentUser,
  hashPassword,
  requireAuth,
  setSessionCookie,
  verifyPassword,
} from '../lib/auth';
import { addCredits } from '../lib/credits';
import { AppError, parseWith, readJson } from '../lib/http';
import { envInt, normalizeEmail, nowIso } from '../lib/util';

type AuthEnv = { Bindings: Bindings; Variables: Variables };

export const authRoutes = new Hono<AuthEnv>();

const registerSchema = z.object({
  email: z.string().email('Invalid email').max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
  name: z.string().trim().max(120).optional(),
});

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(200),
});

const attempts = new Map<string, number[]>();

function checkRateLimit(key: string, limit = 10, windowMs = 15 * 60_000): void {
  const now = Date.now();
  const list = (attempts.get(key) ?? []).filter((time) => now - time < windowMs);
  if (list.length >= limit) {
    throw new AppError(
      429,
      'Too many attempts. Wait 15 minutes and try again.',
      'RATE_LIMITED',
    );
  }
  list.push(now);
  attempts.set(key, list);
  if (attempts.size > 5000) attempts.clear();
}

export function toPublicUser(user: UserRow): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    credits: user.credits,
    created_at: user.created_at,
  };
}

authRoutes.post('/register', async (c) => {
  const ip = c.req.header('CF-Connecting-IP') || 'local';
  const body = parseWith(registerSchema, await readJson(c));
  checkRateLimit(`register:${ip}`, 5, 60 * 60_000);

  const email = normalizeEmail(body.email);
  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string }>();
  if (existing) {
    throw new AppError(409, 'This email is already in use. Sign in instead.', 'EMAIL_TAKEN');
  }

  const now = nowIso();
  const userId = `usr_${crypto.randomUUID()}`;
  const passwordHash = await hashPassword(body.password);

  try {
    await c.env.DB.prepare(
      `INSERT INTO users
        (id, email, password_hash, name, role, status, credits, signup_bonus_paid,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, 'user', 'active', 0, 0, ?, ?)`,
    )
      .bind(userId, email, passwordHash, body.name ?? null, now, now)
      .run();
  } catch {
    throw new AppError(409, 'This email is already in use.', 'EMAIL_TAKEN');
  }

  const bonus = envInt(c.env.SIGNUP_BONUS_CREDITS, 0);
  if (bonus > 0) {
    await addCredits(c.env, userId, bonus, 'signup_bonus', `signup:${userId}`, {
      note: 'Signup bonus',
    });
    await c.env.DB.prepare('UPDATE users SET signup_bonus_paid = 1 WHERE id = ?')
      .bind(userId)
      .run();
  }

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(userId)
    .first<UserRow>();
  if (!user) throw new AppError(500, 'Failed to create account', 'REGISTER_FAILED');

  const session = await createSession(c.env, userId, {
    userAgent: c.req.header('User-Agent'),
    ip,
  });
  await setSessionCookie(c, session.token);

  return c.json({ user: toPublicUser(user), credits: user.credits }, 201);
});

authRoutes.post('/login', async (c) => {
  const ip = c.req.header('CF-Connecting-IP') || 'local';
  const body = parseWith(loginSchema, await readJson(c));
  const email = normalizeEmail(body.email);
  checkRateLimit(`login:${ip}:${email}`, 10);

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE email = ?')
    .bind(email)
    .first<UserRow>();

  if (!user || !(await verifyPassword(body.password, user.password_hash))) {
    throw new AppError(401, 'Email or password is incorrect.', 'INVALID_CREDENTIALS');
  }
  if (user.status !== 'active') {
    throw new AppError(403, 'This account is disabled.', 'ACCOUNT_DISABLED');
  }

  const now = nowIso();
  await c.env.DB.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?')
    .bind(now, now, user.id)
    .run();

  const session = await createSession(c.env, user.id, {
    userAgent: c.req.header('User-Agent'),
    ip,
  });
  await setSessionCookie(c, session.token);

  return c.json({ user: toPublicUser({ ...user, last_login_at: now }) });
});

authRoutes.post('/logout', async (c) => {
  await destroySession(c);
  clearSessionCookie(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', requireAuth, async (c) => {
  const user = c.get('user');
  return c.json({ user: toPublicUser(user) });
});

authRoutes.patch('/me', requireAuth, async (c) => {
  const body = parseWith(
    z.object({ name: z.string().trim().min(1).max(120).optional() }),
    await readJson(c),
  );
  if (body.name) {
    await c.env.DB.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?')
      .bind(body.name, nowIso(), c.get('user').id)
      .run();
  }
  const user = await getCurrentUser(c);
  return c.json({ user: user ? toPublicUser(user) : null });
});
