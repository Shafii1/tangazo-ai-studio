import type { Bindings, PostRow, SocialAccountRow } from '../types';
import { refundPost } from './schedule';
import { claimWebhookEvent } from './webhook-store';
import { nowIso } from './util';

export type PostPeerEvent = {
  version?: string;
  id?: string;
  type?: string;
  createdAt?: string;
  data?: {
    post?: {
      id?: string;
      status?: string;
      publishedAt?: string | null;
    };
    platforms?: Array<{
      platform?: string;
      integrationId?: string;
      status?: string;
      platformPostId?: string | null;
      platformPostUrl?: string | null;
      publishedAt?: string | null;
      errorMessage?: string | null;
      warningMessage?: string | null;
    }>;
    account?: {
      id?: string;
      platform?: string;
      platformUserId?: string | null;
      username?: string | null;
      displayName?: string | null;
      status?: string;
      reason?: string | null;
    };
  };
};

/**
 * Apply a PostPeer post/account event to D1. PostPeer sends one final event
 * per API post, with all platform results in data.platforms.
 */
export async function applyPostPeerEvent(
  env: Bindings,
  event: PostPeerEvent,
): Promise<{ ok: boolean; message: string; updated: number }> {
  const fresh = await claimWebhookEvent(env, 'postpeer', event.id, event.type);
  if (!fresh) {
    return { ok: true, message: 'Duplicate event ignored', updated: 0 };
  }

  const type = event.type ?? '';

  if (type.startsWith('account.')) {
    const accountEvent = event.data?.account;
    if (!accountEvent?.id) {
      return { ok: false, message: 'account.id is missing', updated: 0 };
    }
    const status =
      type === 'account.disconnected' || accountEvent.status === 'disconnected'
        ? 'disconnected'
        : 'reconnect_required';
    await env.DB.prepare(
      `UPDATE social_accounts
       SET status = ?, updated_at = ?
       WHERE provider = 'postpeer' AND external_profile_id = ?`,
    )
      .bind(status, nowIso(), accountEvent.id)
      .run();
    return { ok: true, message: `Account set to ${status}`, updated: 1 };
  }

  if (!type.startsWith('post.')) {
    return { ok: true, message: `Event ${type || 'unknown'} imepuuzwa`, updated: 0 };
  }

  const postId = event.data?.post?.id;
  if (!postId) return { ok: false, message: 'data.post.id is missing', updated: 0 };

  const rows = await env.DB.prepare(
    `SELECT * FROM posts WHERE provider = 'postpeer' AND external_post_id = ?`,
  )
    .bind(postId)
    .all<PostRow>();
  const posts = rows.results ?? [];
  if (!posts.length) {
    return { ok: true, message: 'Post not found yet (it may still be publishing)', updated: 0 };
  }

  const platforms = event.data?.platforms ?? [];
  let updated = 0;

  for (const post of posts) {
    const platformResult =
      platforms.find((item) => item.platform === post.platform) ??
      platforms.find((item) => item.integrationId === post.social_account_id) ??
      (platforms.length === 0 ? undefined : platforms[0]);

    let status = post.status;
    let error = post.error;
    let externalUrl = post.external_url;
    let postedAt = post.posted_at;

    if (type === 'post.published') {
      status = 'posted';
      postedAt = event.data?.post?.publishedAt ?? nowIso();
      error = null;
    } else if (type === 'post.failed') {
      status = 'failed';
      error = platformResult?.errorMessage ?? 'PostPeer: post failed';
    } else if (type === 'post.partial') {
      if (platformResult?.status === 'published') {
        status = 'posted';
        postedAt = platformResult.publishedAt ?? nowIso();
        error = platformResult.warningMessage ?? null;
      } else {
        status = 'failed';
        error = platformResult?.errorMessage ?? 'PostPeer: partial failure';
      }
    } else if (type === 'post.scheduled') {
      status = 'queued';
    }

    if (platformResult?.platformPostUrl) externalUrl = platformResult.platformPostUrl;

    await env.DB.prepare(
      `UPDATE posts
       SET status = ?, error = ?, external_url = ?, posted_at = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(status, error, externalUrl, postedAt, nowIso(), post.id)
      .run();

    if (status === 'failed') {
      await refundPost(env, post);
    }
    updated += 1;
  }

  return { ok: true, message: `Post ${updated} imesasishwa`, updated };
}

export function socialAccountStatusLabel(account: SocialAccountRow): string {
  if (account.status === 'reconnect_required') return 'Inahitaji kuunganishwa upya';
  if (account.status === 'disconnected') return 'Imetenganishwa';
  return 'Hai';
}
