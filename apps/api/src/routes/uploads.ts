import { Hono } from 'hono';
import { z } from 'zod';
import type { Bindings, Variables } from '../types';
import { requireAuth } from '../lib/auth';
import { AppError, parseWith, readJson } from '../lib/http';
import { extensionFor, presignPut, publicUrl, signUploadToken, verifyUploadToken } from '../lib/r2';
import { id, nowIso } from '../lib/util';

type AppEnv = { Bindings: Bindings; Variables: Variables };

export const uploadRoutes = new Hono<AppEnv>();

const uploadSchema = z.object({
  kind: z.enum(['avatar', 'screen']),
  filename: z.string().max(300).optional(),
  content_type: z.string().max(100),
  size_bytes: z.number().int().positive().max(300 * 1024 * 1024).optional(),
});

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'];

uploadRoutes.post('/presign', requireAuth, async (c) => {
  const user = c.get('user');
  const body = parseWith(uploadSchema, await readJson(c));

  const allowed = body.kind === 'avatar' ? IMAGE_TYPES : VIDEO_TYPES;
  if (!allowed.includes(body.content_type)) {
    throw new AppError(
      400,
      body.kind === 'avatar'
        ? 'Avatar must be JPEG, PNG or WebP.'
        : 'Screen recording must be MP4, MOV or WebM.',
      'UNSUPPORTED_MEDIA_TYPE',
    );
  }

  const maxBytes = body.kind === 'avatar' ? 15 * 1024 * 1024 : 250 * 1024 * 1024;
  if (body.size_bytes && body.size_bytes > maxBytes) {
    throw new AppError(
      413,
      `File is too large. Limit is ${Math.round(maxBytes / 1024 / 1024)}MB.`,
      'FILE_TOO_LARGE',
    );
  }

  const ext = extensionFor(body.content_type);
  const key = `uploads/${user.id}/${body.kind}/${id('up')}.${ext}`;
  const hasR2Keys = Boolean(c.env.R2_ACCESS_KEY_ID && c.env.R2_SECRET_ACCESS_KEY);
  const uploadUrl = hasR2Keys
    ? await presignPut(c.env, key, body.content_type, 3600)
    : `/api/uploads/direct?key=${encodeURIComponent(key)}&token=${encodeURIComponent(
        await signUploadToken(c.env.SESSION_SECRET || 'dev-upload-secret', {
          key,
          userId: user.id,
          kind: body.kind,
          exp: Date.now() + 3600_000,
        }),
      )}`;
  const readUrl = publicUrl(c.env, key) ?? '';
  const pub = publicUrl(c.env, key);

  await c.env.DB.prepare(
    `INSERT INTO uploads (id, user_id, key, kind, content_type, size_bytes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id('upl'),
      user.id,
      key,
      body.kind,
      body.content_type,
      body.size_bytes ?? null,
      nowIso(),
    )
    .run();

  return c.json({
    key,
    upload_url: uploadUrl,
    read_url: readUrl,
    public_url: pub,
    content_type: body.content_type,
    expires_in: 3600,
  });
});

uploadRoutes.put('/direct', requireAuth, async (c) => {
  const user = c.get('user');
  const key = c.req.query('key') ?? '';
  const token = c.req.query('token') ?? '';
  const payload = await verifyUploadToken(
    c.env.SESSION_SECRET || 'dev-upload-secret',
    token,
  );

  if (!payload || payload.userId !== user.id || payload.key !== key) {
    throw new AppError(403, 'Invalid upload token.', 'INVALID_UPLOAD_TOKEN');
  }
  if (!key.startsWith(`uploads/${user.id}/`)) {
    throw new AppError(403, 'Invalid upload key.', 'INVALID_UPLOAD_KEY');
  }

  const contentType = c.req.header('content-type') || 'application/octet-stream';
  const contentLength = Number(c.req.header('content-length') ?? 0);
  const maxBytes = 100 * 1024 * 1024;
  if (contentLength > maxBytes) {
    throw new AppError(413, 'File is too large. Limit is 100MB.', 'FILE_TOO_LARGE');
  }
  if (!c.req.raw.body) {
    throw new AppError(400, 'Upload body is empty.', 'EMPTY_UPLOAD');
  }

  await c.env.MEDIA.put(key, c.req.raw.body, {
    httpMetadata: { contentType },
  });

  return c.json({ ok: true, key, public_url: publicUrl(c.env, key) });
});
