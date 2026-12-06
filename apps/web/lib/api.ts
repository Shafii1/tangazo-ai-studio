import type { UploadResult } from './types';

const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8787').replace(
  /\/+$/,
  '',
);

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export function apiUrl(path: string): string {
  return `${API_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      ...init,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new ApiError(
      'Could not connect to the server. Make sure the API is running.',
      0,
      'NETWORK_ERROR',
    );
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const body = (data ?? {}) as { error?: string; code?: string; details?: unknown };
    throw new ApiError(
      body.error || `Error (${res.status})`,
      res.status,
      body.code || 'API_ERROR',
      body.details,
    );
  }

  return data as T;
}

export async function uploadFile(
  file: File,
  kind: 'avatar' | 'screen',
): Promise<UploadResult> {
  const presign = await api<UploadResult>('/api/uploads/presign', {
    method: 'POST',
    body: JSON.stringify({
      kind,
      filename: file.name,
      content_type: file.type,
      size_bytes: file.size,
    }),
  });

  const target = /^https?:\/\//i.test(presign.upload_url)
    ? presign.upload_url
    : apiUrl(presign.upload_url);

  const uploaded = await fetch(target, {
    method: 'PUT',
    headers: { 'Content-Type': presign.content_type },
    body: file,
    credentials: 'include',
  });

  if (!uploaded.ok) {
    throw new ApiError(
      'Failed to upload the file to storage. Check R2 CORS.',
      uploaded.status,
      'UPLOAD_FAILED',
    );
  }

  return presign;
}

export function formatTZS(value: number): string {
  return `TZS ${Math.round(value).toLocaleString('en-US')}`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('sw-TZ', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function timeAgo(value: string | null | undefined): string {
  if (!value) return '—';
  const diff = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(diff)) return '—';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return `${days} days ago`;
}

export function modeLabel(mode: string): string {
  switch (mode) {
    case '1min_ad':
      return '1-minute ad';
    case 'app_demo_mobile':
      return 'App demo (mobile)';
    case 'app_demo_desktop':
      return 'App demo (desktop)';
    case '5min_story':
      return '5-minute story';
    default:
      return mode;
  }
}

export function modeDescription(mode: string): string {
  switch (mode) {
    case '1min_ad':
      return '1-minute talking head with captions and a Swahili voice.';
    case 'app_demo_mobile':
      return 'Mobile screen recording plus a small avatar in the corner.';
    case 'app_demo_desktop':
      return 'Desktop screen recording on top plus the avatar below.';
    case '5min_story':
      return 'Five one-minute scenes combined into a single story.';
    default:
      return '';
  }
}

export function platformLabel(platform: string): string {
  switch (platform) {
    case 'tiktok':
      return 'TikTok';
    case 'instagram':
      return 'Instagram';
    case 'facebook':
      return 'Facebook';
    default:
      return platform;
  }
}

export function statusLabel(status: string): string {
  switch (status) {
    case 'queued':
      return 'Queued';
    case 'scripting':
      return 'Writing script';
    case 'rendering':
      return 'Rendering';
    case 'ready':
      return 'Ready';
    case 'failed':
      return 'Failed';
    case 'expired':
      return 'Expired';
    case 'posted':
      return 'Posted';
    case 'posting':
      return 'Posting';
    default:
      return status;
  }
}

export function statusTone(status: string): string {
  switch (status) {
    case 'ready':
    case 'posted':
      return 'bg-mint-500/15 text-mint-300 border-mint-500/30';
    case 'failed':
    case 'expired':
      return 'bg-red-500/10 text-red-300 border-red-500/30';
    case 'rendering':
    case 'scripting':
    case 'queued':
    case 'posting':
      return 'bg-sun-400/10 text-sun-300 border-sun-400/30';
    default:
      return 'bg-white/5 text-white/70 border-white/10';
  }
}

export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}
