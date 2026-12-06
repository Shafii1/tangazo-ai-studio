import type { Bindings } from '../types';
import { nowIso } from './util';

/**
 * Insert a provider event id once. Returns false when this delivery is a
 * duplicate (PostPeer retries, Settlo retries, etc.).
 */
export async function claimWebhookEvent(
  env: Bindings,
  provider: string,
  eventId: string | undefined,
  eventType: string | undefined,
): Promise<boolean> {
  if (!eventId) return true;
  try {
    const result = await env.DB.prepare(
      `INSERT INTO webhook_events (id, provider, event_type, received_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`,
    )
      .bind(eventId, provider, eventType ?? null, nowIso())
      .run();
    return Boolean(result.meta.changes);
  } catch {
    // If the store is unavailable, process the event; the post/payment update
    // is itself idempotent.
    return true;
  }
}
