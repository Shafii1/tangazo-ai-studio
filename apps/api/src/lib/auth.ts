import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Bindings, UserRow, Variables } from '../types';
import {
  addDays,
  base64UrlDecode,
  base64UrlEncode,
  constantTimeEqual,
  hmacSha256Hex,
  nowIso,
  randomToken,
  sha256Hex,
} from './util';

const PBKDF2_ITERATIONS = 100_000; // Cloudflare Workers WebCrypto caps PBKDF2 at 100k.
const SESSION_COOKIE = 'tangazo_session';
const SESSION_DAYS = 30;

type AuthEnv = { Bindings: Bindings; Variables: Variables };

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    material,
    256,
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(new Uint8Array(bits))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number.parseInt(parts[1] ?? '', 10);
  if (!Number.isFinite(iterations) || iterations < 10_000) return false;
  const salt = base64ToBytes(parts[2] ?? '');
  const expected = parts[3] ?? '';
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    material,
    256,
  );
  const actual = bytesToBase64(new Uint8Array(bits));
  return constantTimeEqual(actual, expected);
}

export function sessionCookieOptions(env: Bindings) {
  const sameSite = (env.COOKIE_SAMESITE || 'Lax') as 'Lax' | 'Strict' | 'None';
  const secure = sameSite === 'None' || env.APP_ENV === 'production';
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
    domain: env.COOKIE_DOMAIN || undefined,
  };
}

export async function createSession(
  env: Bindings,
  userId: string,
  meta: { userAgent?: string; ip?: string },
): Promise<{ token: string; expiresAt: string }> {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = addDays(SESSION_DAYS);
  await env.DB.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, user_agent, ip, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      `ses_${crypto.randomUUID()}`,
      userId,
      tokenHash,
      expiresAt,
      meta.userAgent?.slice(0, 500) ?? null,
      meta.ip ?? null,
      nowIso(),
    )
    .run();
  return { token, expiresAt };
}

export async function setSessionCookie(c: Context<AuthEnv>, token: string): Promise<void> {
  setCookie(c, SESSION_COOKIE, token, sessionCookieOptions(c.env));
}

export function clearSessionCookie(c: Context<AuthEnv>): void {
  deleteCookie(c, SESSION_COOKIE, {
    path: '/',
    domain: c.env.COOKIE_DOMAIN || undefined,
  });
}

export async function destroySession(c: Context<AuthEnv>): Promise<void> {
  const token = readSessionToken(c);
  if (token) {
    const tokenHash = await sha256Hex(token);
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
  }
  clearSessionCookie(c);
}

export function readSessionToken(c: Context<AuthEnv>): string | null {
  const cookie = getCookie(c, SESSION_COOKIE);
  if (cookie) return cookie;
  const header = c.req.header('Authorization');
  if (header?.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

export async function getCurrentUser(c: Context<AuthEnv>): Promise<UserRow | null> {
  const token = readSessionToken(c);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await c.env.DB.prepare(
    `SELECT u.* FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'
     LIMIT 1`,
  )
    .bind(tokenHash, nowIso())
    .first<UserRow>();
  return row ?? null;
}

export const requireAuth: MiddlewareHandler<AuthEnv> = async (c, next) => {
  const user = await getCurrentUser(c);
  if (!user) {
    return c.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
  }
  c.set('user', user);
  await next();
};

export async function signState(
  payload: Record<string, unknown>,
  secret: string,
  ttlSeconds = 900,
): Promise<string> {
  const body = base64UrlEncode(
    new TextEncoder().encode(
      JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds }),
    ),
  );
  const sig = await hmacSha256Hex(secret, body);
  return `${body}.${sig}`;
}

export async function verifyState<T extends Record<string, unknown>>(
  state: string,
  secret: string,
): Promise<T | null> {
  const [body, sig] = state.split('.');
  if (!body || !sig) return null;
  const expected = await hmacSha256Hex(secret, body);
  if (!(await constantTimeEqual(sig, expected))) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(base64UrlDecode(body))) as T & {
      exp?: number;
    };
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}
