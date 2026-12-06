import type {
  Bindings,
  PostRow,
  ScheduleRow,
  SocialAccountRow,
  UserRow,
  VideoRow,
} from '../types';
import { addCredits, autopilotCreditsPerPost, debitCredits } from './credits';
import { AppError } from './http';
import { resolveMediaUrl } from './r2';
import { publishVideo, SocialError } from './social';
import { buildCaption, createVideoJob, videoInputSchema } from './video-service';
import {
  addSeconds,
  envInt,
  errorMessage,
  id,
  jitterSeconds,
  nowIso,
  parseJson,
} from './util';

export const DEFAULT_TIMEZONE = 'Africa/Dar_es_Salaam';

export function isValidPostTime(value: string): boolean {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);
}

type Parts = { year: number; month: number; day: number; hour: number; minute: number };

function zonedParts(timeZone: string, date: Date): Parts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
  };
}

function timeZoneOffsetMs(timeZone: string, date: Date): number {
  const p = zonedParts(timeZone, date);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0);
  return asUtc - date.getTime();
}

function zonedTimeToUtc(
  timeZone: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const offset = timeZoneOffsetMs(timeZone, new Date(guess));
  return guess - offset;
}

/**
 * Next occurrence of `HH:MM` in `timeZone`, plus 0..jitterWindowSeconds of
 * jitter. The jitter spreads hundreds of 04:00 schedules across the following
 * 30 minutes instead of hitting social APIs at the same second.
 */
export function computeNextRunAt(
  postTime: string,
  timeZone: string,
  from: Date = new Date(),
  seed = '',
  jitterWindowSeconds = 1800,
): string {
  const [hourRaw, minuteRaw] = postTime.split(':');
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    throw new AppError(400, 'Invalid time. Use HH:MM.', 'INVALID_TIME');
  }

  let tz = timeZone || DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
  } catch {
    tz = DEFAULT_TIMEZONE;
  }

  const local = zonedParts(tz, from);
  let target = zonedTimeToUtc(tz, local.year, local.month, local.day, hour, minute);
  if (target <= from.getTime()) {
    const nextDay = new Date(Date.UTC(local.year, local.month - 1, local.day + 1));
    target = zonedTimeToUtc(
      tz,
      nextDay.getUTCFullYear(),
      nextDay.getUTCMonth() + 1,
      nextDay.getUTCDate(),
      hour,
      minute,
    );
  }

  const jitter = jitterSeconds(
    `${seed}:${local.year}-${local.month}-${local.day}-${postTime}`,
    jitterWindowSeconds,
  );
  return new Date(target + jitter * 1000).toISOString();
}

export function scheduleJitterWindow(env: Bindings): number {
  return envInt(env.POST_JITTER_SECONDS, 900);
}

export function parseTargetAccountIds(schedule: Pick<ScheduleRow, 'target_account_ids'>): string[] {
  const ids = parseJson<string[]>(schedule.target_account_ids, []);
  return Array.isArray(ids) ? ids.filter((value) => typeof value === 'string') : [];
}

export async function listSchedules(env: Bindings, userId: string) {
  const result = await env.DB.prepare(
    'SELECT * FROM schedules WHERE user_id = ? ORDER BY created_at DESC',
  )
    .bind(userId)
    .all<ScheduleRow>();
  return (result.results ?? []).map(publicSchedule);
}

export function publicSchedule(schedule: ScheduleRow) {
  return {
    id: schedule.id,
    name: schedule.name,
    mode: schedule.mode,
    prompt: schedule.prompt,
    voice: schedule.voice,
    avatar_key: schedule.avatar_key,
    avatar_url: schedule.avatar_url,
    device_type: schedule.device_type,
    target_account_ids: parseTargetAccountIds(schedule),
    post_time: schedule.post_time,
    timezone: schedule.timezone,
    active: Boolean(schedule.active),
    next_run_at: schedule.next_run_at,
    last_run_at: schedule.last_run_at,
    last_video_id: schedule.last_video_id,
    last_error: schedule.last_error,
    created_at: schedule.created_at,
  };
}

export async function getSchedule(
  env: Bindings,
  userId: string,
  scheduleId: string,
): Promise<ScheduleRow | null> {
  return env.DB.prepare('SELECT * FROM schedules WHERE id = ? AND user_id = ?')
    .bind(scheduleId, userId)
    .first<ScheduleRow>();
}

export async function processDueSchedules(env: Bindings, limit = 10): Promise<number> {
  const rows = await env.DB.prepare(
    `SELECT * FROM schedules
     WHERE active = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?
     ORDER BY next_run_at ASC LIMIT ?`,
  )
    .bind(nowIso(), limit)
    .all<ScheduleRow>();

  let started = 0;
  for (const schedule of rows.results ?? []) {
    const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?')
      .bind(schedule.user_id)
      .first<UserRow>();
    if (!user || user.status !== 'active') {
      await env.DB.prepare(
        'UPDATE schedules SET active = 0, last_error = ?, updated_at = ? WHERE id = ?',
      )
        .bind('Akaunti is missing au imezimwa.', nowIso(), schedule.id)
        .run();
      continue;
    }

    const runAt = schedule.next_run_at ?? nowIso();
    const nextRun = computeNextRunAt(
      schedule.post_time,
      schedule.timezone,
      new Date(),
      `${schedule.id}:${runAt}`,
      scheduleJitterWindow(env),
    );

    try {
      const input = videoInputSchema.parse({
        prompt: schedule.prompt,
        mode: schedule.mode,
        voice: schedule.voice,
        avatar_key: schedule.avatar_key ?? undefined,
        avatar_url: schedule.avatar_url ?? undefined,
        screen_key: schedule.screen_key ?? undefined,
        client_request_id: `schedule_${schedule.id}_${runAt}`.slice(0, 120),
      });

      const { video } = await createVideoJob(env, user, input, { scheduleId: schedule.id });
      await env.DB.prepare(
        `UPDATE schedules
         SET last_run_at = ?, last_video_id = ?, last_error = NULL,
             next_run_at = ?, updated_at = ?
         WHERE id = ?`,
      )
        .bind(nowIso(), video.id, nextRun, nowIso(), schedule.id)
        .run();
      started += 1;
    } catch (err) {
      await env.DB.prepare(
        `UPDATE schedules
         SET last_run_at = ?, last_error = ?, next_run_at = ?, updated_at = ?
         WHERE id = ?`,
      )
        .bind(nowIso(), errorMessage(err).slice(0, 900), nextRun, nowIso(), schedule.id)
        .run();
    }
  }

  return started;
}

export async function createPostsForVideo(
  env: Bindings,
  video: VideoRow,
  accountIds: string[],
  options: { scheduleId?: string | null; jitterWindowSeconds?: number } = {},
): Promise<{ created: number; skipped: Array<{ accountId: string; reason: string }> }> {
  const uniqueIds = Array.from(new Set(accountIds)).slice(0, 20);
  if (uniqueIds.length === 0) {
    return { created: 0, skipped: [{ accountId: '*', reason: 'Hakuna akaunti iliyochaguliwa.' }] };
  }

  const accounts: SocialAccountRow[] = [];
  for (const accountId of uniqueIds) {
    const account = await env.DB.prepare(
      `SELECT * FROM social_accounts
       WHERE id = ? AND user_id = ? AND status = 'active'`,
    )
      .bind(accountId, video.user_id)
      .first<SocialAccountRow>();
    if (account) accounts.push(account);
  }

  if (!accounts.length) {
    return { created: 0, skipped: [{ accountId: '*', reason: 'Akaunti hazipatikani.' }] };
  }

  const mediaUrl = await resolveMediaUrl(env, {
    key: video.output_key,
    url: video.output_url,
  });
  if (!mediaUrl) {
    throw new AppError(409, 'Video has no media URL. Generate it again.', 'VIDEO_NOT_READY');
  }

  const caption = buildCaption(video);
  const jitterWindow = options.jitterWindowSeconds ?? scheduleJitterWindow(env);
  const cost = autopilotCreditsPerPost(env);
  const skipped: Array<{ accountId: string; reason: string }> = [];
  let created = 0;

  for (const account of accounts) {
    const idempotencyKey = `post:${video.id}:${account.id}`.slice(0, 120);
    const existing = await env.DB.prepare(
      'SELECT id FROM posts WHERE idempotency_key = ?',
    )
      .bind(idempotencyKey)
      .first<{ id: string }>();
    if (existing) continue;

    const debit = await debitCredits(
      env,
      video.user_id,
      cost,
      'post_debit',
      `${idempotencyKey}:debit`,
      { video_id: video.id, account_id: account.id },
    );
    if (!debit.ok) {
      skipped.push({
        accountId: account.id,
        reason: `Credits hazitoshi kwa post (${cost}).`,
      });
      continue;
    }

    const postId = id('pst');
    const delay = jitterSeconds(`${idempotencyKey}:${nowIso()}`, jitterWindow);
    const scheduledFor = addSeconds(delay);
    try {
      await env.DB.prepare(
        `INSERT INTO posts
          (id, user_id, video_id, schedule_id, social_account_id, provider, platform,
           status, caption, media_url, idempotency_key, scheduled_for, next_attempt_at,
           attempts, credits_cost, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      )
        .bind(
          postId,
          video.user_id,
          video.id,
          options.scheduleId ?? video.schedule_id ?? null,
          account.id,
          account.provider,
          account.platform,
          caption,
          mediaUrl,
          idempotencyKey,
          scheduledFor,
          scheduledFor,
          cost,
          nowIso(),
          nowIso(),
        )
        .run();
      created += 1;
    } catch {
      await addCredits(env, video.user_id, cost, 'refund', `${idempotencyKey}:insert_refund`);
      skipped.push({ accountId: account.id, reason: 'Failed kuunda post.' });
    }
  }

  return { created, skipped };
}

export async function dispatchDuePosts(env: Bindings, limit = 10): Promise<number> {
  const rows = await env.DB.prepare(
    `SELECT * FROM posts
     WHERE status = 'queued' AND next_attempt_at <= ?
     ORDER BY next_attempt_at ASC LIMIT ?`,
  )
    .bind(nowIso(), limit)
    .all<PostRow>();

  let sent = 0;
  for (const post of rows.results ?? []) {
    const account = await env.DB.prepare('SELECT * FROM social_accounts WHERE id = ?')
      .bind(post.social_account_id)
      .first<SocialAccountRow>();
    const video = await env.DB.prepare('SELECT * FROM videos WHERE id = ?')
      .bind(post.video_id)
      .first<VideoRow>();

    if (!account || account.status !== 'active' || !video || video.status !== 'ready') {
      await env.DB.prepare(
        `UPDATE posts SET status = 'failed', error = ?, updated_at = ? WHERE id = ?`,
      )
        .bind('Akaunti au video haipatikani.', nowIso(), post.id)
        .run();
      await refundPost(env, post);
      continue;
    }

    await env.DB.prepare(
      `UPDATE posts SET status = 'posting', updated_at = ? WHERE id = ?`,
    )
      .bind(nowIso(), post.id)
      .run();

    try {
      const mediaUrl =
        (await resolveMediaUrl(env, { key: video.output_key, url: video.output_url })) ??
        post.media_url;

      const result = await publishVideo(env, account, {
        caption: post.caption,
        mediaUrl,
        idempotencyKey: post.idempotency_key,
      });

      await env.DB.prepare(
        `UPDATE posts
         SET status = 'posted', external_post_id = ?, external_url = ?,
             error = NULL, posted_at = ?, updated_at = ?
         WHERE id = ?`,
      )
        .bind(result.externalPostId, result.externalUrl, nowIso(), nowIso(), post.id)
        .run();
      sent += 1;
    } catch (err) {
      const retryable = err instanceof SocialError ? err.retryable : true;
      const attempts = post.attempts + 1;
      const message = errorMessage(err).slice(0, 900);

      if (retryable && attempts < 4) {
        const backoff = Math.min(3600, 60 * 2 ** attempts) + jitterSeconds(post.id + attempts, 120);
        await env.DB.prepare(
          `UPDATE posts
           SET status = 'queued', attempts = ?, next_attempt_at = ?, error = ?, updated_at = ?
           WHERE id = ?`,
        )
          .bind(attempts, addSeconds(backoff), message, nowIso(), post.id)
          .run();
      } else {
        await env.DB.prepare(
          `UPDATE posts SET status = 'failed', attempts = ?, error = ?, updated_at = ?
           WHERE id = ?`,
        )
          .bind(attempts, message, nowIso(), post.id)
          .run();
        await refundPost(env, post);
      }
    }
  }

  return sent;
}

export async function refundPost(env: Bindings, post: PostRow): Promise<void> {
  if (post.refunded || post.credits_cost <= 0) return;
  const result = await addCredits(
    env,
    post.user_id,
    post.credits_cost,
    'refund',
    `post:${post.id}:refund`,
    { reason: 'social_post_failed' },
  );
  if (result.ok) {
    await env.DB.prepare(
      `UPDATE posts SET refunded = 1, updated_at = ? WHERE id = ? AND refunded = 0`,
    )
      .bind(nowIso(), post.id)
      .run();
  }
}

export async function listPosts(env: Bindings, userId: string, limit = 50) {
  const result = await env.DB.prepare(
    `SELECT p.*, v.mode, v.output_url, v.output_key, s.display_name
     FROM posts p
     LEFT JOIN videos v ON v.id = p.video_id
     LEFT JOIN social_accounts s ON s.id = p.social_account_id
     WHERE p.user_id = ?
     ORDER BY p.created_at DESC LIMIT ?`,
  )
    .bind(userId, Math.min(100, Math.max(1, limit)))
    .all();
  return (result.results ?? []).map((row) => {
    const raw = row as Record<string, unknown>;
    return {
      id: raw.id,
      video_id: raw.video_id,
      provider: raw.provider,
      platform: raw.platform,
      status: raw.status,
      caption: raw.caption,
      external_url: raw.external_url,
      error: raw.error,
      attempts: raw.attempts,
      credits_cost: raw.credits_cost,
      scheduled_for: raw.scheduled_for,
      posted_at: raw.posted_at,
      display_name: raw.display_name,
      created_at: raw.created_at,
    };
  });
}
