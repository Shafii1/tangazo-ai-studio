import { z } from 'zod';
import type {
  Bindings,
  GeneratedScript,
  UserRow,
  VideoMode,
  VideoRow,
} from '../types';
import { AppError } from './http';
import { addCredits, creditsForMode, debitCredits } from './credits';
import { generateScript } from './groq';
import { moderateText } from './moderation';
import { presignPut, resolveMediaUrl, isOwnedKey, signUploadToken } from './r2';
import {
  dispatchRunPod,
  isMockRenderer,
  markVideoFailed,
  recordQueuedJob,
} from './runpod';
import {
  addDays,
  envInt,
  errorMessage,
  id,
  nowIso,
  parseJson,
  truncate,
} from './util';

export const VIDEO_MODES = [
  '1min_ad',
  'app_demo_mobile',
  'app_demo_desktop',
  '5min_story',
] as const;

export const VOICES = ['sw-TZ-DaudiNeural', 'sw-TZ-RehemaNeural'] as const;

export const videoInputSchema = z.object({
  prompt: z.string().trim().min(10, 'Description is too short').max(4000),
  mode: z.enum(VIDEO_MODES),
  voice: z.enum(VOICES),
  avatar_key: z.string().max(500).optional(),
  avatar_url: z.string().url().max(2000).optional(),
  screen_key: z.string().max(500).optional(),
  screen_url: z.string().url().max(2000).optional(),
  client_request_id: z.string().min(8).max(120).optional(),
});

export type VideoInput = z.infer<typeof videoInputSchema>;

const MOCK_VIDEO_URL =
  'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4';

export function modeDurationSeconds(mode: VideoMode): number {
  return mode === '5min_story' ? 300 : 60;
}

export function modeDeviceType(mode: VideoMode): 'mobile' | 'desktop' | 'none' {
  if (mode === 'app_demo_mobile') return 'mobile';
  if (mode === 'app_demo_desktop') return 'desktop';
  return 'none';
}

export function buildCaption(video: Pick<VideoRow, 'caption' | 'hashtags'>): string {
  const tags = parseJson<string[]>(video.hashtags, []);
  const base = (video.caption || '').trim();
  const tagLine = tags.join(' ');
  if (!tagLine) return base;
  if (base.includes(tagLine)) return base;
  return `${base}\n\n${tagLine}`.trim();
}

async function getVideoInternal(
  env: Bindings,
  userId: string,
  videoId: string,
): Promise<VideoRow | null> {
  return env.DB.prepare('SELECT * FROM videos WHERE id = ? AND user_id = ?')
    .bind(videoId, userId)
    .first<VideoRow>();
}

export async function createVideoJob(
  env: Bindings,
  user: UserRow,
  input: VideoInput,
  options: { scheduleId?: string } = {},
): Promise<{ video: VideoRow; duplicate: boolean }> {
  if (input.client_request_id) {
    const existing = await env.DB.prepare(
      'SELECT * FROM videos WHERE user_id = ? AND client_request_id = ?',
    )
      .bind(user.id, input.client_request_id)
      .first<VideoRow>();
    if (existing) return { video: existing, duplicate: true };
  }

  const maxActive = envInt(env.MAX_ACTIVE_VIDEOS_PER_USER, 3);
  const active = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM videos
     WHERE user_id = ? AND status IN ('queued', 'scripting', 'rendering')`,
  )
    .bind(user.id)
    .first<{ count: number }>();
  if ((active?.count ?? 0) >= maxActive) {
    throw new AppError(
      429,
      `Una video ${maxActive} zinazotengenezwa. Subiri moja ikamilike kwanza.`,
      'TOO_MANY_ACTIVE_VIDEOS',
    );
  }

  if (!input.avatar_key && !input.avatar_url) {
    throw new AppError(400, 'Choose or upload a Master Avatar first.', 'AVATAR_REQUIRED');
  }
  if (input.avatar_key && !isOwnedKey(user.id, input.avatar_key)) {
    throw new AppError(400, 'Invalid avatar key.', 'INVALID_AVATAR_KEY');
  }

  const needsScreen =
    input.mode === 'app_demo_mobile' || input.mode === 'app_demo_desktop';
  if (needsScreen && !input.screen_key && !input.screen_url) {
    throw new AppError(
      400,
      'App demo mode requires a screen recording.',
      'SCREEN_REQUIRED',
    );
  }
  if (input.screen_key && !isOwnedKey(user.id, input.screen_key)) {
    throw new AppError(400, 'Invalid screen key.', 'INVALID_SCREEN_KEY');
  }

  const moderation = await moderateText(env, { userId: user.id, text: input.prompt });
  if (moderation.verdict === 'block') {
    throw new AppError(
      400,
      `Request blocked: ${moderation.reason}`,
      'CONTENT_BLOCKED',
      { categories: moderation.categories },
    );
  }

  const videoId = id('vid');
  const cost = creditsForMode(env, input.mode);
  const debit = await debitCredits(env, user.id, cost, 'video_debit', `video:${videoId}:debit`, {
    mode: input.mode,
    schedule_id: options.scheduleId ?? null,
  });
  if (!debit.ok) {
    throw new AppError(
      402,
      `Credits hazitoshi. Unahitaji ${cost} credits.`,
      'INSUFFICIENT_CREDITS',
      { required: cost, balance: debit.balance ?? 0 },
    );
  }

  const now = nowIso();
  try {
    await env.DB.prepare(
      `INSERT INTO videos
        (id, user_id, client_request_id, mode, status, prompt, voice, avatar_key,
         avatar_url, screen_key, screen_url, device_type, duration_seconds,
         credits_cost, provider, schedule_id, moderation_verdict, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'scripting', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        videoId,
        user.id,
        input.client_request_id ?? null,
        input.mode,
        input.prompt,
        input.voice,
        input.avatar_key ?? null,
        input.avatar_url ?? null,
        input.screen_key ?? null,
        input.screen_url ?? null,
        modeDeviceType(input.mode),
        modeDurationSeconds(input.mode),
        cost,
        isMockRenderer(env) ? 'mock' : 'runpod',
        options.scheduleId ?? null,
        moderation.verdict,
        now,
        now,
      )
      .run();
  } catch (err) {
    // Most likely the unique client_request_id raced. Refund and return the
    // existing row if we can find it.
    await addCredits(env, user.id, cost, 'refund', `video:${videoId}:insert_refund`, {
      reason: 'video_insert_failed',
    });
    if (input.client_request_id) {
      const existing = await env.DB.prepare(
        'SELECT * FROM videos WHERE user_id = ? AND client_request_id = ?',
      )
        .bind(user.id, input.client_request_id)
        .first<VideoRow>();
      if (existing) return { video: existing, duplicate: true };
    }
    throw new AppError(500, `Failed to save video: ${errorMessage(err)}`, 'INSERT_FAILED');
  }

  try {
    const script = await generateScript(env, {
      prompt: input.prompt,
      mode: input.mode,
      voice: input.voice,
    });

    const avatarUrl = await resolveMediaUrl(env, {
      key: input.avatar_key,
      url: input.avatar_url,
    });
    const screenUrl = await resolveMediaUrl(env, {
      key: input.screen_key,
      url: input.screen_url,
    });
    if (!avatarUrl) throw new AppError(400, 'Avatar haipatikani.', 'AVATAR_REQUIRED');
    if (needsScreen && !screenUrl) {
      throw new AppError(400, 'Screen recording haipatikani.', 'SCREEN_REQUIRED');
    }

    const outputKey = `videos/${user.id}/${videoId}.mp4`;
    const expiresAt = addDays(envInt(env.VIDEO_RETENTION_DAYS, 14));

    if (isMockRenderer(env)) {
      const readyAt = nowIso();
      await env.DB.prepare(
        `UPDATE videos
         SET status = 'ready', script_json = ?, caption = ?, hashtags = ?,
             output_key = NULL, output_url = ?, ready_at = ?, expires_at = ?,
             updated_at = ?
         WHERE id = ?`,
      )
        .bind(
          JSON.stringify(script),
          script.caption,
          JSON.stringify(script.hashtags),
          env.MOCK_VIDEO_URL || MOCK_VIDEO_URL,
          readyAt,
          expiresAt,
          readyAt,
          videoId,
        )
        .run();
      await recordQueuedJob(env, videoId, 'Mock renderer: video ya majaribio imekamilika.');
      return { video: (await getVideoInternal(env, user.id, videoId))!, duplicate: false };
    }

    const uploadUrl =
      env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY
        ? await presignPut(env, outputKey, 'video/mp4', 6 * 3600)
        : `${(env.API_PUBLIC_URL || 'http://localhost:8787').replace(/\/+$/, '')}/api/internal/videos/${videoId}/upload?token=${encodeURIComponent(
            await signUploadToken(
              env.RUNPOD_WEBHOOK_SECRET || env.SESSION_SECRET || 'dev-upload-secret',
              {
                key: outputKey,
                userId: user.id,
                videoId,
                exp: Date.now() + 6 * 3600 * 1000,
              },
            ),
          )}`;
    const payload = {
      video_id: videoId,
      mode: input.mode,
      voice: input.voice,
      script_text: script.script,
      scenes: script.scenes,
      avatar_url: avatarUrl,
      screen_recording_url: screenUrl,
      device_type: modeDeviceType(input.mode),
      output_upload_url: uploadUrl,
      output_key: outputKey,
      output_content_type: 'video/mp4',
      width: 1080,
      height: 1920,
      fps: 30,
      language: 'sw',
      is_ai_generated: true,
    };

    const jobId = await dispatchRunPod(env, payload);
    const updatedAt = nowIso();
    await env.DB.prepare(
      `UPDATE videos
       SET status = 'rendering', script_json = ?, caption = ?, hashtags = ?,
           output_key = ?, runpod_job_id = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(
        JSON.stringify(script),
        script.caption,
        JSON.stringify(script.hashtags),
        outputKey,
        jobId,
        updatedAt,
        videoId,
      )
      .run();
    await recordQueuedJob(env, videoId, `RunPod job ${jobId} imepokelewa.`);

    return { video: (await getVideoInternal(env, user.id, videoId))!, duplicate: false };
  } catch (err) {
    await markVideoFailed(
      env,
      videoId,
      truncate(errorMessage(err), 900),
    );
    if (err instanceof AppError) throw err;
    throw new AppError(502, `Failed to start render: ${errorMessage(err)}`, 'RENDER_FAILED');
  }
}

export function publicVideo(video: VideoRow, script?: GeneratedScript | null) {
  const parsedScript = script ?? parseJson<GeneratedScript | null>(video.script_json, null);
  const hashtags = parseJson<string[]>(video.hashtags, []);
  const isReady = video.status === 'ready';
  const downloadPath = `/api/videos/${video.id}/download`;
  return {
    id: video.id,
    mode: video.mode,
    status: video.status,
    prompt: video.prompt,
    voice: video.voice,
    device_type: video.device_type,
    duration_seconds: video.duration_seconds,
    credits_cost: video.credits_cost,
    script: parsedScript,
    caption: video.caption,
    hashtags,
    output_url: video.output_url,
    video_url: isReady ? video.output_url || downloadPath : null,
    download_url: isReady ? downloadPath : null,
    error: video.error,
    runpod_job_id: video.runpod_job_id,
    schedule_id: video.schedule_id,
    created_at: video.created_at,
    updated_at: video.updated_at,
    ready_at: video.ready_at,
    expires_at: video.expires_at,
  };
}

export async function listVideos(
  env: Bindings,
  userId: string,
  options: { limit?: number; offset?: number; status?: string } = {},
) {
  const limit = Math.min(60, Math.max(1, options.limit ?? 30));
  const offset = Math.max(0, options.offset ?? 0);
  const params: unknown[] = [userId];
  let where = 'user_id = ? AND status <> \'expired\'';
  if (options.status) {
    where += ' AND status = ?';
    params.push(options.status);
  }
  const result = await env.DB.prepare(
    `SELECT * FROM videos WHERE ${where}
     ORDER BY created_at DESC LIMIT ? OFFSET ?`,
  )
    .bind(...params, limit, offset)
    .all<VideoRow>();
  return (result.results ?? []).map((video) => publicVideo(video));
}

export async function getVideo(
  env: Bindings,
  userId: string,
  videoId: string,
): Promise<VideoRow | null> {
  return getVideoInternal(env, userId, videoId);
}

export async function deleteVideo(
  env: Bindings,
  userId: string,
  videoId: string,
): Promise<boolean> {
  const video = await getVideoInternal(env, userId, videoId);
  if (!video) return false;
  if (video.output_key) {
    try {
      await env.MEDIA.delete(video.output_key);
    } catch {
      // Lifecycle rules will eventually remove it.
    }
  }
  await env.DB.prepare('DELETE FROM videos WHERE id = ? AND user_id = ?')
    .bind(videoId, userId)
    .run();
  return true;
}

export async function dashboardStats(env: Bindings, userId: string) {
  const stats = await env.DB.prepare(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) AS ready,
       SUM(CASE WHEN status IN ('scripting','rendering','queued') THEN 1 ELSE 0 END) AS processing,
       SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
     FROM videos WHERE user_id = ? AND status <> 'expired'`,
  )
    .bind(userId)
    .first<{ total: number; ready: number; processing: number; failed: number }>();

  const schedules = await env.DB.prepare(
    'SELECT COUNT(*) AS active FROM schedules WHERE user_id = ? AND active = 1',
  )
    .bind(userId)
    .first<{ active: number }>();

  const accounts = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM social_accounts
     WHERE user_id = ? AND status = 'active'`,
  )
    .bind(userId)
    .first<{ count: number }>();

  return {
    videos: {
      total: stats?.total ?? 0,
      ready: stats?.ready ?? 0,
      processing: stats?.processing ?? 0,
      failed: stats?.failed ?? 0,
    },
    schedules: schedules?.active ?? 0,
    social_accounts: accounts?.count ?? 0,
  };
}
