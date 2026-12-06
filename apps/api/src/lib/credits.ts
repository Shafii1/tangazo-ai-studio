import type { Bindings, VideoMode } from '../types';
import { envInt, id, nowIso } from './util';

export type DebitResult =
  | { ok: true; balance: number; duplicate: boolean }
  | { ok: false; reason: 'insufficient' | 'error'; balance?: number };

export function creditsForMode(env: Bindings, mode: VideoMode): number {
  switch (mode) {
    case '1min_ad':
      return envInt(env.CREDITS_PER_1MIN, 10);
    case 'app_demo_mobile':
    case 'app_demo_desktop':
      return envInt(env.CREDITS_PER_APP_DEMO, 12);
    case '5min_story':
      return envInt(env.CREDITS_PER_5MIN, 60);
    default:
      return 10;
  }
}

export function autopilotCreditsPerPost(env: Bindings): number {
  return envInt(env.AUTOPILOT_CREDITS_PER_POST, 2);
}

async function ledgerExists(
  env: Bindings,
  userId: string,
  kind: string,
  reference: string,
): Promise<boolean> {
  const row = await env.DB.prepare(
    'SELECT id FROM credits_ledger WHERE user_id = ? AND kind = ? AND reference = ? LIMIT 1',
  )
    .bind(userId, kind, reference)
    .first<{ id: string }>();
  return Boolean(row);
}

/**
 * Atomically deduct credits and append a ledger row.
 * `reference` must be unique per logical operation; retries are idempotent.
 */
export async function debitCredits(
  env: Bindings,
  userId: string,
  amount: number,
  kind: string,
  reference: string,
  metadata?: Record<string, unknown>,
): Promise<DebitResult> {
  if (!Number.isInteger(amount) || amount <= 0) {
    return { ok: false, reason: 'error' };
  }

  if (await ledgerExists(env, userId, kind, reference)) {
    const row = await env.DB.prepare('SELECT credits FROM users WHERE id = ?')
      .bind(userId)
      .first<{ credits: number }>();
    return { ok: true, balance: row?.credits ?? 0, duplicate: true };
  }

  let updated: { credits: number } | null = null;
  try {
    updated = await env.DB.prepare(
      `UPDATE users
       SET credits = credits - ?, updated_at = ?
       WHERE id = ? AND credits >= ?
       RETURNING credits`,
    )
      .bind(amount, nowIso(), userId, amount)
      .first<{ credits: number }>();
  } catch {
    return { ok: false, reason: 'error' };
  }

  if (!updated) {
    const row = await env.DB.prepare('SELECT credits FROM users WHERE id = ?')
      .bind(userId)
      .first<{ credits: number }>();
    return { ok: false, reason: 'insufficient', balance: row?.credits ?? 0 };
  }

  try {
    await env.DB.prepare(
      `INSERT INTO credits_ledger
        (id, user_id, delta, balance_after, kind, reference, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id('led'),
        userId,
        -amount,
        updated.credits,
        kind,
        reference,
        metadata ? JSON.stringify(metadata) : null,
        nowIso(),
      )
      .run();
  } catch {
    // Unique-reference race: a concurrent retry already recorded this debit.
    // Return the money and report a duplicate.
    await env.DB.prepare('UPDATE users SET credits = credits + ?, updated_at = ? WHERE id = ?')
      .bind(amount, nowIso(), userId)
      .run();
    return { ok: true, balance: updated.credits + amount, duplicate: true };
  }

  return { ok: true, balance: updated.credits, duplicate: false };
}

/** Add credits (top-up, signup bonus, refund) and append a ledger row. */
export async function addCredits(
  env: Bindings,
  userId: string,
  amount: number,
  kind: string,
  reference: string,
  metadata?: Record<string, unknown>,
): Promise<{ ok: boolean; balance: number; duplicate: boolean }> {
  if (!Number.isInteger(amount) || amount <= 0) {
    return { ok: false, balance: 0, duplicate: false };
  }

  if (await ledgerExists(env, userId, kind, reference)) {
    const row = await env.DB.prepare('SELECT credits FROM users WHERE id = ?')
      .bind(userId)
      .first<{ credits: number }>();
    return { ok: true, balance: row?.credits ?? 0, duplicate: true };
  }

  const updated = await env.DB.prepare(
    `UPDATE users
     SET credits = credits + ?, updated_at = ?
     WHERE id = ?
     RETURNING credits`,
  )
    .bind(amount, nowIso(), userId)
    .first<{ credits: number }>();

  if (!updated) return { ok: false, balance: 0, duplicate: false };

  try {
    await env.DB.prepare(
      `INSERT INTO credits_ledger
        (id, user_id, delta, balance_after, kind, reference, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id('led'),
        userId,
        amount,
        updated.credits,
        kind,
        reference,
        metadata ? JSON.stringify(metadata) : null,
        nowIso(),
      )
      .run();
  } catch {
    await env.DB.prepare('UPDATE users SET credits = credits - ?, updated_at = ? WHERE id = ?')
      .bind(amount, nowIso(), userId)
      .run();
    return { ok: true, balance: updated.credits - amount, duplicate: true };
  }

  return { ok: true, balance: updated.credits, duplicate: false };
}

export async function refundCredits(
  env: Bindings,
  userId: string,
  amount: number,
  reference: string,
  metadata?: Record<string, unknown>,
): Promise<boolean> {
  const result = await addCredits(env, userId, amount, 'refund', reference, metadata);
  return result.ok;
}

export async function getBalance(env: Bindings, userId: string): Promise<number> {
  const row = await env.DB.prepare('SELECT credits FROM users WHERE id = ?')
    .bind(userId)
    .first<{ credits: number }>();
  return row?.credits ?? 0;
}

export async function getLedger(env: Bindings, userId: string, limit = 50) {
  const result = await env.DB.prepare(
    `SELECT id, delta, balance_after, kind, reference, metadata_json, created_at
     FROM credits_ledger WHERE user_id = ?
     ORDER BY created_at DESC LIMIT ?`,
  )
    .bind(userId, Math.min(100, Math.max(1, limit)))
    .all();
  return result.results;
}
