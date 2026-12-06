import { Hono } from 'hono';
import { z } from 'zod';
import type { Bindings, Variables } from '../types';
import { requireAuth } from '../lib/auth';
import { AppError, parseWith, readJson } from '../lib/http';
import { presignGet } from '../lib/r2';
import { createPostsForVideo } from '../lib/schedule';
import {
  createVideoJob,
  deleteVideo,
  getVideo,
  listVideos,
  publicVideo,
  videoInputSchema,
} from '../lib/video-service';
import { nowIso } from '../lib/util';

type AppEnv = { Bindings: Bindings; Variables: Variables };

export const videoRoutes = new Hono<AppEnv>();

videoRoutes.post('/', requireAuth, async (c) => {
  const user = c.get('user');
  const raw = await readJson(c);
  const input = parseWith(videoInputSchema, {
    voice: 'sw-TZ-DaudiNeural',
    ...(raw && typeof raw === 'object' ? raw : {}),
  });
  const result = await createVideoJob(c.env, user, input);
  return c.json(
    {
      video: publicVideo(result.video),
      duplicate: result.duplicate,
      credits: (await c.env.DB.prepare('SELECT credits FROM users WHERE id = ?')
        .bind(user.id)
        .first<{ credits: number }>())?.credits,
    },
    result.duplicate ? 200 : 201,
  );
});

videoRoutes.get('/', requireAuth, async (c) => {
  const limit = Number.parseInt(c.req.query('limit') ?? '30', 10);
  const offset = Number.parseInt(c.req.query('offset') ?? '0', 10);
  const status = c.req.query('status');
  const videos = await listVideos(c.env, c.get('user').id, {
    limit: Number.isFinite(limit) ? limit : 30,
    offset: Number.isFinite(offset) ? offset : 0,
    status: status || undefined,
  });
  return c.json({ videos });
});

videoRoutes.get('/:id', requireAuth, async (c) => {
  const video = await getVideo(c.env, c.get('user').id, c.req.param('id'));
  if (!video) throw new AppError(404, 'Video not found.', 'VIDEO_NOT_FOUND');
  return c.json({ video: publicVideo(video) });
});

videoRoutes.get('/:id/download', requireAuth, async (c) => {
  const video = await getVideo(c.env, c.get('user').id, c.req.param('id'));
  if (!video) throw new AppError(404, 'Video not found.', 'VIDEO_NOT_FOUND');
  if (video.status !== 'ready') {
    throw new AppError(409, 'Video is not ready yet.', 'VIDEO_NOT_READY');
  }
  if (video.output_url && /^https?:\/\//i.test(video.output_url)) {
    return c.redirect(video.output_url, 302);
  }
  if (video.output_key) {
    const url = await presignGet(c.env, video.output_key, 3600);
    return c.redirect(url, 302);
  }
  throw new AppError(404, 'Video file not found.', 'VIDEO_FILE_MISSING');
});

videoRoutes.delete('/:id', requireAuth, async (c) => {
  const deleted = await deleteVideo(c.env, c.get('user').id, c.req.param('id'));
  if (!deleted) throw new AppError(404, 'Video not found.', 'VIDEO_NOT_FOUND');
  return c.json({ ok: true });
});

const postNowSchema = z.object({
  account_ids: z.array(z.string().min(1)).min(1).max(10),
});

videoRoutes.post('/:id/post', requireAuth, async (c) => {
  const user = c.get('user');
  const video = await getVideo(c.env, user.id, c.req.param('id'));
  if (!video) throw new AppError(404, 'Video not found.', 'VIDEO_NOT_FOUND');
  if (video.status !== 'ready') {
    throw new AppError(409, 'Wait for the video to finish first.', 'VIDEO_NOT_READY');
  }

  const body = parseWith(postNowSchema, await readJson(c));
  const result = await createPostsForVideo(c.env, video, body.account_ids, {
    jitterWindowSeconds: 120,
  });

  if (result.created === 0) {
    const creditIssue = result.skipped.some((item) => item.reason.includes('Credits'));
    throw new AppError(
      creditIssue ? 402 : 409,
      creditIssue
        ? 'Credits hazitoshi kwa kuposti. Ongeza credits kwanza.'
        : result.skipped[0]?.reason || 'Failed kuunda post.',
      creditIssue ? 'INSUFFICIENT_CREDITS' : 'POST_FAILED',
      { skipped: result.skipped },
    );
  }

  return c.json(
    {
      created: result.created,
      skipped: result.skipped,
      message:
        result.created > 0
          ? `Post ${result.created} zimepangwa. Zitatoka ndani ya dakika chache.`
          : 'Hakuna post iliyoundwa.',
    },
    201,
  );
});

videoRoutes.get('/:id/posts', requireAuth, async (c) => {
  const user = c.get('user');
  const video = await getVideo(c.env, user.id, c.req.param('id'));
  if (!video) throw new AppError(404, 'Video not found.', 'VIDEO_NOT_FOUND');

  const result = await c.env.DB.prepare(
    `SELECT p.id, p.platform, p.status, p.external_url, p.error, p.scheduled_for,
            p.posted_at, p.created_at, s.display_name
     FROM posts p LEFT JOIN social_accounts s ON s.id = p.social_account_id
     WHERE p.video_id = ? AND p.user_id = ?
     ORDER BY p.created_at DESC`,
  )
    .bind(video.id, user.id)
    .all();

  return c.json({ posts: result.results ?? [], now: nowIso() });
});
