import { Hono } from 'hono';
import { z } from 'zod';
import type { Bindings, ScheduleRow, Variables } from '../types';
import { requireAuth } from '../lib/auth';
import { AppError, parseWith, readJson } from '../lib/http';
import { isOwnedKey } from '../lib/r2';
import {
  computeNextRunAt,
  createPostsForVideo,
  DEFAULT_TIMEZONE,
  getSchedule,
  isValidPostTime,
  listSchedules,
  parseTargetAccountIds,
  publicSchedule,
  scheduleJitterWindow,
} from '../lib/schedule';
import { createVideoJob, VIDEO_MODES, VOICES, videoInputSchema } from '../lib/video-service';
import { id, nowIso } from '../lib/util';

type AppEnv = { Bindings: Bindings; Variables: Variables };

export const scheduleRoutes = new Hono<AppEnv>();

const createSchema = z.object({
  name: z.string().trim().max(120).optional(),
  prompt: z.string().trim().min(10).max(4000),
  mode: z.enum(VIDEO_MODES),
  voice: z.enum(VOICES).default('sw-TZ-DaudiNeural'),
  avatar_key: z.string().max(500).optional(),
  avatar_url: z.string().url().max(2000).optional(),
  screen_key: z.string().max(500).optional(),
  target_account_ids: z.array(z.string().min(1)).min(1).max(10),
  post_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Tumia muda HH:MM'),
  timezone: z.string().max(80).optional(),
});

const updateSchema = z.object({
  name: z.string().trim().max(120).optional(),
  active: z.boolean().optional(),
  post_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).optional(),
  timezone: z.string().max(80).optional(),
  target_account_ids: z.array(z.string().min(1)).min(1).max(10).optional(),
});

async function validateAccounts(
  env: Bindings,
  userId: string,
  accountIds: string[],
): Promise<void> {
  const unique = Array.from(new Set(accountIds));
  for (const accountId of unique) {
    const row = await env.DB.prepare(
      `SELECT id FROM social_accounts
       WHERE id = ? AND user_id = ? AND status = 'active'`,
    )
      .bind(accountId, userId)
      .first<{ id: string }>();
    if (!row) {
      throw new AppError(400, 'One social account was not found.', 'INVALID_ACCOUNT');
    }
  }
}

scheduleRoutes.get('/', requireAuth, async (c) => {
  return c.json({ schedules: await listSchedules(c.env, c.get('user').id) });
});

scheduleRoutes.post('/', requireAuth, async (c) => {
  const user = c.get('user');
  const body = parseWith(createSchema, await readJson(c));

  if (!body.avatar_key && !body.avatar_url) {
    throw new AppError(400, 'Choose a Master Avatar.', 'AVATAR_REQUIRED');
  }
  if (body.avatar_key && !isOwnedKey(user.id, body.avatar_key)) {
    throw new AppError(400, 'Invalid avatar key.', 'INVALID_AVATAR_KEY');
  }
  if (body.screen_key && !isOwnedKey(user.id, body.screen_key)) {
    throw new AppError(400, 'Invalid screen key.', 'INVALID_SCREEN_KEY');
  }
  if (
    (body.mode === 'app_demo_mobile' || body.mode === 'app_demo_desktop') &&
    !body.screen_key
  ) {
    throw new AppError(400, 'App demo mode requires a screen recording.', 'SCREEN_REQUIRED');
  }
  if (!isValidPostTime(body.post_time)) {
    throw new AppError(400, 'Invalid time.', 'INVALID_TIME');
  }

  await validateAccounts(c.env, user.id, body.target_account_ids);

  const scheduleId = id('sch');
  const timezone = body.timezone || DEFAULT_TIMEZONE;
  const nextRun = computeNextRunAt(
    body.post_time,
    timezone,
    new Date(),
    scheduleId,
    scheduleJitterWindow(c.env),
  );

  await c.env.DB.prepare(
    `INSERT INTO schedules
      (id, user_id, name, mode, prompt, voice, avatar_key, avatar_url, screen_key,
       device_type, target_account_ids, post_time, timezone, active, next_run_at,
       created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
  )
    .bind(
      scheduleId,
      user.id,
      body.name ?? null,
      body.mode,
      body.prompt,
      body.voice,
      body.avatar_key ?? null,
      body.avatar_url ?? null,
      body.screen_key ?? null,
      body.mode === 'app_demo_mobile'
        ? 'mobile'
        : body.mode === 'app_demo_desktop'
          ? 'desktop'
          : 'none',
      JSON.stringify(body.target_account_ids),
      body.post_time,
      timezone,
      nextRun,
      nowIso(),
      nowIso(),
    )
    .run();

  const schedule = await getSchedule(c.env, user.id, scheduleId);
  return c.json({ schedule: schedule ? publicSchedule(schedule) : null }, 201);
});

scheduleRoutes.patch('/:id', requireAuth, async (c) => {
  const user = c.get('user');
  const schedule = await getSchedule(c.env, user.id, c.req.param('id'));
  if (!schedule) throw new AppError(404, 'Schedule not found.', 'SCHEDULE_NOT_FOUND');

  const body = parseWith(updateSchema, await readJson(c));
  if (body.target_account_ids) {
    await validateAccounts(c.env, user.id, body.target_account_ids);
  }

  const active = body.active ?? Boolean(schedule.active);
  const postTime = body.post_time ?? schedule.post_time;
  const timezone = body.timezone ?? schedule.timezone;

  let nextRun: string | null = schedule.next_run_at;
  if (!active) nextRun = null;
  else if (body.active === true || body.post_time || body.timezone || !nextRun) {
    nextRun = computeNextRunAt(
      postTime,
      timezone,
      new Date(),
      `${schedule.id}:${nowIso()}`,
      scheduleJitterWindow(c.env),
    );
  }

  await c.env.DB.prepare(
    `UPDATE schedules
     SET name = ?, active = ?, post_time = ?, timezone = ?, target_account_ids = ?,
         next_run_at = ?, last_error = NULL, updated_at = ?
     WHERE id = ? AND user_id = ?`,
  )
    .bind(
      body.name ?? schedule.name,
      active ? 1 : 0,
      postTime,
      timezone,
      body.target_account_ids
        ? JSON.stringify(body.target_account_ids)
        : schedule.target_account_ids,
      nextRun,
      nowIso(),
      schedule.id,
      user.id,
    )
    .run();

  const updated = await getSchedule(c.env, user.id, schedule.id);
  return c.json({ schedule: updated ? publicSchedule(updated) : null });
});

scheduleRoutes.delete('/:id', requireAuth, async (c) => {
  const result = await c.env.DB.prepare('DELETE FROM schedules WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.get('user').id)
    .run();
  if (!result.meta.changes) {
    throw new AppError(404, 'Schedule not found.', 'SCHEDULE_NOT_FOUND');
  }
  return c.json({ ok: true });
});

scheduleRoutes.post('/:id/run', requireAuth, async (c) => {
  const user = c.get('user');
  const schedule = await getSchedule(c.env, user.id, c.req.param('id'));
  if (!schedule) throw new AppError(404, 'Schedule not found.', 'SCHEDULE_NOT_FOUND');

  const input = videoInputSchema.parse({
    prompt: schedule.prompt,
    mode: schedule.mode,
    voice: schedule.voice,
    avatar_key: schedule.avatar_key ?? undefined,
    avatar_url: schedule.avatar_url ?? undefined,
    screen_key: schedule.screen_key ?? undefined,
    client_request_id: `manual_${schedule.id}_${Date.now()}`.slice(0, 120),
  });

  const result = await createVideoJob(c.env, user, input, { scheduleId: schedule.id });
  await c.env.DB.prepare(
    'UPDATE schedules SET last_run_at = ?, last_video_id = ?, last_error = NULL, updated_at = ? WHERE id = ?',
  )
    .bind(nowIso(), result.video.id, nowIso(), schedule.id)
    .run();

  return c.json({ video: result.video }, 201);
});

scheduleRoutes.post('/:id/post-last', requireAuth, async (c) => {
  const user = c.get('user');
  const schedule = await getSchedule(c.env, user.id, c.req.param('id'));
  if (!schedule || !schedule.last_video_id) {
    throw new AppError(404, 'This schedule has no video yet.', 'NO_LAST_VIDEO');
  }
  const video = await c.env.DB.prepare('SELECT * FROM videos WHERE id = ? AND user_id = ?')
    .bind(schedule.last_video_id, user.id)
    .first<import('../types').VideoRow>();
  if (!video || video.status !== 'ready') {
    throw new AppError(409, 'The last video is not ready yet.', 'VIDEO_NOT_READY');
  }

  const result = await createPostsForVideo(
    c.env,
    video,
    parseTargetAccountIds(schedule),
    { scheduleId: schedule.id, jitterWindowSeconds: 120 },
  );
  return c.json(result, result.created ? 201 : 409);
});
