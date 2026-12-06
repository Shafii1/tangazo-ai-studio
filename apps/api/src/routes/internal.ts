import { Hono } from 'hono';
import type { Bindings, Variables } from '../types';
import { AppError } from '../lib/http';
import { publicUrl, verifyUploadToken } from '../lib/r2';
import { nowIso } from '../lib/util';

type AppEnv = { Bindings: Bindings; Variables: Variables };

export const internalRoutes = new Hono<AppEnv>();

/**
 * RunPod uploads the final MP4 here when the deployment does not have R2 S3
 * credentials. The URL is signed per video and short-lived; the body streams
 * straight into the R2 binding.
 */
internalRoutes.put('/videos/:id/upload', async (c) => {
  const videoId = c.req.param('id');
  const token = c.req.query('token') ?? '';
  const secret = c.env.RUNPOD_WEBHOOK_SECRET || c.env.SESSION_SECRET;
  if (!secret) {
    throw new AppError(500, 'Upload signing secret is not configured.', 'UPLOAD_NOT_CONFIGURED');
  }

  const payload = await verifyUploadToken(secret, token);
  if (!payload || payload.videoId !== videoId || !payload.key.startsWith('videos/')) {
    throw new AppError(403, 'Invalid upload token.', 'INVALID_UPLOAD_TOKEN');
  }

  const video = await c.env.DB.prepare(
    'SELECT user_id, output_key, status FROM videos WHERE id = ?',
  )
    .bind(videoId)
    .first<{ user_id: string; output_key: string | null; status: string }>();

  if (!video || video.user_id !== payload.userId || video.output_key !== payload.key) {
    throw new AppError(403, 'Upload does not match this video.', 'UPLOAD_MISMATCH');
  }

  const contentLength = Number(c.req.header('content-length') ?? 0);
  if (contentLength > 300 * 1024 * 1024) {
    throw new AppError(413, 'Video is too large. Limit is 300MB.', 'FILE_TOO_LARGE');
  }
  if (!c.req.raw.body) {
    throw new AppError(400, 'Upload body is empty.', 'EMPTY_UPLOAD');
  }

  const contentType = c.req.header('content-type') || 'video/mp4';
  await c.env.MEDIA.put(payload.key, c.req.raw.body, {
    httpMetadata: { contentType },
  });

  await c.env.DB.prepare(
    `UPDATE videos SET output_key = ?, updated_at = ? WHERE id = ?`,
  )
    .bind(payload.key, nowIso(), videoId)
    .run();

  return c.json({
    ok: true,
    key: payload.key,
    public_url: publicUrl(c.env, payload.key),
  });
});
