import { Hono } from 'hono';
import type { Bindings, ScheduleRow, Variables } from '../types';
import { AppError, readJson } from '../lib/http';
import { applyRunPodResult } from '../lib/runpod';
import { handleFlutterwaveWebhook, handleSelcomWebhook, handleSettloWebhook } from '../lib/payments';
import {
  createPostsForVideo,
  parseTargetAccountIds,
  scheduleJitterWindow,
} from '../lib/schedule';
import { applyPostPeerEvent, type PostPeerEvent } from '../lib/post-events';
import { constantTimeEqual, errorMessage, hmacSha256Hex, nowIso } from '../lib/util';

type AppEnv = { Bindings: Bindings; Variables: Variables };

export const webhookRoutes = new Hono<AppEnv>();

webhookRoutes.post('/runpod', async (c) => {
  const expected = c.env.RUNPOD_WEBHOOK_SECRET;
  const token = c.req.query('token') ?? c.req.header('x-webhook-token') ?? '';
  if (!expected || !(await constantTimeEqual(token, expected))) {
    throw new AppError(401, 'Invalid webhook token.', 'INVALID_WEBHOOK_TOKEN');
  }

  const body = (await readJson(c)) as {
    id?: string;
    status?: string;
    output?: unknown;
    error?: string;
  };

  if (!body.id || !body.status) {
    throw new AppError(400, 'Incomplete webhook payload.', 'INVALID_PAYLOAD');
  }

  const video = await applyRunPodResult(
    c.env,
    body.id,
    body.status,
    body.output as never,
    body.error,
  );

  if (video?.status === 'ready' && video.schedule_id) {
    const schedule = await c.env.DB.prepare('SELECT * FROM schedules WHERE id = ?')
      .bind(video.schedule_id)
      .first<ScheduleRow>();

    if (schedule?.active) {
      try {
        await createPostsForVideo(c.env, video, parseTargetAccountIds(schedule), {
          scheduleId: schedule.id,
          jitterWindowSeconds: scheduleJitterWindow(c.env),
        });
      } catch (err) {
        await c.env.DB.prepare(
          'INSERT INTO job_events (video_id, status, message, created_at) VALUES (?, ?, ?, ?)',
        )
          .bind(video.id, 'auto_post_error', errorMessage(err).slice(0, 900), nowIso())
          .run()
          .catch(() => undefined);
      }
    }
  }

  return c.json({ ok: true, video_id: video?.id ?? null, status: video?.status ?? null });
});

webhookRoutes.post('/flutterwave', async (c) => {
  const raw = await c.req.text();
  const signature = c.req.header('verif-hash') ?? null;
  const result = await handleFlutterwaveWebhook(c.env, raw, signature);
  if (!result.ok && result.message === 'Invalid signature') {
    throw new AppError(401, result.message, 'INVALID_SIGNATURE');
  }
  return c.json({ status: result.ok ? 'ok' : 'ignored', message: result.message });
});

webhookRoutes.post('/selcom', async (c) => {
  const raw = await c.req.text();
  const result = await handleSelcomWebhook(c.env, raw);
  return c.json({ status: result.ok ? 'ok' : 'ignored', message: result.message });
});

webhookRoutes.post('/settlo', async (c) => {
  const raw = await c.req.text();
  const signature = c.req.header('Settlo-Signature') ?? null;
  const result = await handleSettloWebhook(c.env, raw, signature);
  if (!result.ok && result.message === 'Invalid signature') {
    throw new AppError(401, result.message, 'INVALID_SIGNATURE');
  }
  return c.json({ status: result.ok ? 'ok' : 'ignored', message: result.message });
});

webhookRoutes.post('/postpeer', async (c) => {
  const secret = c.env.POSTPEER_WEBHOOK_SECRET;
  if (!secret) {
    throw new AppError(500, 'POSTPEER_WEBHOOK_SECRET is not configured.', 'WEBHOOK_NOT_CONFIGURED');
  }

  const timestamp = c.req.header('X-PostPeer-Timestamp');
  const signature = c.req.header('X-PostPeer-Signature');
  const raw = await c.req.text();

  if (!timestamp || !signature) {
    throw new AppError(400, 'Missing webhook headers.', 'INVALID_WEBHOOK');
  }

  const timestampNumber = Number(timestamp);
  if (
    !Number.isFinite(timestampNumber) ||
    Math.abs(Date.now() / 1000 - timestampNumber) > 300
  ) {
    throw new AppError(401, 'Stale webhook (possible replay).', 'STALE_WEBHOOK');
  }

  const digest = await hmacSha256Hex(secret, `${timestamp}.${raw}`);
  const expected = `sha256=${digest}`;
  if (!(await constantTimeEqual(signature, expected))) {
    throw new AppError(401, 'Invalid signature.', 'INVALID_SIGNATURE');
  }

  let event: PostPeerEvent;
  try {
    event = JSON.parse(raw) as PostPeerEvent;
  } catch {
    throw new AppError(400, 'Invalid JSON.', 'INVALID_JSON');
  }

  const result = await applyPostPeerEvent(c.env, event);
  return c.json({
    ok: result.ok,
    message: result.message,
    updated: result.updated,
  });
});
