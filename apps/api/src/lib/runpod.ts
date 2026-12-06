import type { Bindings, VideoRow } from '../types';
import { addDays, errorMessage, id, nowIso } from './util';
import { publicUrl } from './r2';
import { refundCredits } from './credits';

const RUNPOD_API = 'https://api.runpod.ai/v2';

export type RunPodJobOutput = {
  video_url?: string;
  key?: string;
  duration_seconds?: number;
  message?: string;
};

export function isMockRenderer(env: Bindings): boolean {
  return env.RUNPOD_MODE === 'mock' || (!env.RUNPOD_API_KEY && env.APP_ENV !== 'production');
}

export async function dispatchRunPod(
  env: Bindings,
  input: Record<string, unknown>,
): Promise<string> {
  if (!env.RUNPOD_API_KEY || !env.RUNPOD_ENDPOINT_ID) {
    throw new Error('RunPod is not configured (RUNPOD_API_KEY / RUNPOD_ENDPOINT_ID)');
  }

  const res = await fetch(`${RUNPOD_API}/${env.RUNPOD_ENDPOINT_ID}/run`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RUNPOD_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ input }),
    signal: AbortSignal.timeout(25_000),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`RunPod dispatch failed (${res.status}): ${text.slice(0, 400)}`);
  }

  const json = (await res.json()) as { id?: string };
  if (!json.id) throw new Error('RunPod did not return job id');
  return json.id;
}

export async function getRunPodStatus(
  env: Bindings,
  jobId: string,
): Promise<{ status: string; output?: RunPodJobOutput | string; error?: string }> {
  if (!env.RUNPOD_API_KEY || !env.RUNPOD_ENDPOINT_ID) {
    throw new Error('RunPod is not configured');
  }
  const res = await fetch(`${RUNPOD_API}/${env.RUNPOD_ENDPOINT_ID}/status/${jobId}`, {
    headers: { Authorization: `Bearer ${env.RUNPOD_API_KEY}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`RunPod status failed (${res.status}): ${text.slice(0, 300)}`);
  }
  return (await res.json()) as {
    status: string;
    output?: RunPodJobOutput | string;
    error?: string;
  };
}

function parseOutput(output: RunPodJobOutput | string | undefined): RunPodJobOutput {
  if (!output) return {};
  if (typeof output === 'string') {
    if (/^https?:\/\//i.test(output)) return { video_url: output };
    try {
      return JSON.parse(output) as RunPodJobOutput;
    } catch {
      return { message: output };
    }
  }
  return output;
}

async function logEvent(
  env: Bindings,
  videoId: string,
  status: string,
  message?: string,
): Promise<void> {
  try {
    await env.DB.prepare(
      'INSERT INTO job_events (video_id, status, message, created_at) VALUES (?, ?, ?, ?)',
    )
      .bind(videoId, status, message ?? null, nowIso())
      .run();
  } catch {
    // best effort
  }
}

export async function markVideoFailed(
  env: Bindings,
  videoId: string,
  reason: string,
): Promise<VideoRow | null> {
  const video = await env.DB.prepare('SELECT * FROM videos WHERE id = ?')
    .bind(videoId)
    .first<VideoRow>();
  if (!video) return null;
  if (video.status === 'ready' || video.status === 'failed') return video;

  if (!video.refunded) {
    const refunded = await refundCredits(
      env,
      video.user_id,
      video.credits_cost,
      `video:${video.id}:refund`,
      { video_id: video.id, reason },
    );
    if (refunded) {
      await env.DB.prepare('UPDATE videos SET refunded = 1 WHERE id = ?').bind(video.id).run();
    }
  }

  await env.DB.prepare(
    `UPDATE videos SET status = 'failed', error = ?, updated_at = ? WHERE id = ?`,
  )
    .bind(reason.slice(0, 1000), nowIso(), video.id)
    .run();
  await logEvent(env, video.id, 'failed', reason);
  return { ...video, status: 'failed', error: reason, refunded: 1 };
}

export async function applyRunPodResult(
  env: Bindings,
  jobId: string,
  status: string,
  output?: RunPodJobOutput | string,
  error?: string,
): Promise<VideoRow | null> {
  const video = await env.DB.prepare('SELECT * FROM videos WHERE runpod_job_id = ? LIMIT 1')
    .bind(jobId)
    .first<VideoRow>();
  if (!video) return null;

  const normalized = status.toUpperCase();

  if (normalized === 'FAILED' || normalized === 'CANCELLED' || normalized === 'TIMED_OUT') {
    const reason =
      typeof error === 'string' && error.trim()
        ? error
        : `RunPod: ${normalized}`;
    return markVideoFailed(env, video.id, reason);
  }

  if (normalized !== 'COMPLETED') {
    if (video.status !== 'rendering') {
      await env.DB.prepare(
        `UPDATE videos SET status = 'rendering', updated_at = ? WHERE id = ?`,
      )
        .bind(nowIso(), video.id)
        .run();
      await logEvent(env, video.id, 'rendering', `RunPod status: ${normalized}`);
    }
    return video;
  }

  if (video.status === 'ready') return video;

  const parsed = parseOutput(output);
  const now = nowIso();
  const retentionDays = Number.parseInt(env.VIDEO_RETENTION_DAYS || '14', 10);
  const expiresAt = addDays(Number.isFinite(retentionDays) ? retentionDays : 14);
  const key = parsed.key || video.output_key || `videos/${video.user_id}/${video.id}.mp4`;
  const downloadable = parsed.video_url || publicUrl(env, key) || null;

  await env.DB.prepare(
    `UPDATE videos
     SET status = 'ready', output_key = ?, output_url = ?, error = NULL,
         ready_at = ?, expires_at = ?, updated_at = ?
     WHERE id = ? AND status <> 'ready'`,
  )
    .bind(key, downloadable, now, expiresAt, now, video.id)
    .run();

  await logEvent(env, video.id, 'ready', downloadable ?? key);

  return {
    ...video,
    status: 'ready',
    output_key: key,
    output_url: downloadable,
    ready_at: now,
    expires_at: expiresAt,
    updated_at: now,
  };
}

export async function syncStaleRunPodJobs(env: Bindings, limit = 15): Promise<number> {
  if (isMockRenderer(env)) return 0;
  const cutoff = new Date(Date.now() - 3 * 60_000).toISOString();
  const rows = await env.DB.prepare(
    `SELECT id, runpod_job_id FROM videos
     WHERE status IN ('rendering', 'scripting')
       AND runpod_job_id IS NOT NULL
       AND updated_at < ?
     ORDER BY updated_at ASC LIMIT ?`,
  )
    .bind(cutoff, limit)
    .all<{ id: string; runpod_job_id: string }>();

  let changed = 0;
  for (const row of rows.results ?? []) {
    try {
      const status = await getRunPodStatus(env, row.runpod_job_id);
      const before = await env.DB.prepare('SELECT status FROM videos WHERE id = ?')
        .bind(row.id)
        .first<{ status: string }>();
      const result = await applyRunPodResult(
        env,
        row.runpod_job_id,
        status.status,
        status.output,
        status.error,
      );
      if (result && before?.status !== result.status) changed += 1;
    } catch (err) {
      await logEvent(env, row.id, 'sync_error', errorMessage(err));
    }
  }
  return changed;
}

export async function recordQueuedJob(
  env: Bindings,
  videoId: string,
  message: string,
): Promise<void> {
  await logEvent(env, videoId, 'queued', message);
}

export function newIdempotencyKey(prefix: string): string {
  return `${prefix}_${id('k').slice(2)}`;
}
