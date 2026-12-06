import { AwsClient } from 'aws4fetch';
import type { Bindings } from '../types';
import {
  base64UrlDecode,
  base64UrlEncode,
  constantTimeEqual,
  hmacSha256Hex,
} from './util';

const MAX_PRESIGN_SECONDS = 604_800; // SigV4 hard limit: 7 days

function client(env: Bindings): AwsClient {
  if (
    !env.R2_ACCOUNT_ID ||
    !env.R2_ACCESS_KEY_ID ||
    !env.R2_SECRET_ACCESS_KEY ||
    !env.R2_BUCKET_NAME
  ) {
    throw new Error('R2 is not configured (R2_ACCOUNT_ID / keys / bucket)');
  }
  return new AwsClient({
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    service: 's3',
    region: 'auto',
  });
}

function objectUrl(env: Bindings, key: string): URL {
  const bucket = env.R2_BUCKET_NAME ?? 'tangazo-media';
  return new URL(
    `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${bucket}/${key
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`,
  );
}

export async function presignPut(
  env: Bindings,
  key: string,
  contentType = 'application/octet-stream',
  expiresSeconds = 3600,
): Promise<string> {
  const url = objectUrl(env, key);
  url.searchParams.set(
    'X-Amz-Expires',
    String(Math.min(MAX_PRESIGN_SECONDS, Math.max(60, expiresSeconds))),
  );
  const signed = await client(env).sign(url.toString(), {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    aws: { signQuery: true },
  });
  return signed.url;
}

export async function presignGet(
  env: Bindings,
  key: string,
  expiresSeconds = 6 * 3600,
): Promise<string> {
  const url = objectUrl(env, key);
  url.searchParams.set(
    'X-Amz-Expires',
    String(Math.min(MAX_PRESIGN_SECONDS, Math.max(60, expiresSeconds))),
  );
  const signed = await client(env).sign(url.toString(), {
    method: 'GET',
    aws: { signQuery: true },
  });
  return signed.url;
}

export function publicUrl(env: Bindings, key: string): string | null {
  if (!env.R2_PUBLIC_URL) return null;
  return `${env.R2_PUBLIC_URL.replace(/\/+$/, '')}/${key
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;
}

/**
 * Resolve a stored object key (or an already-public URL) into a URL that
 * RunPod / social APIs can fetch. Public custom domain when configured,
 * otherwise a 7-day signed URL.
 */
export async function resolveMediaUrl(
  env: Bindings,
  input: { key?: string | null; url?: string | null },
): Promise<string | null> {
  if (input.key) {
    const pub = publicUrl(env, input.key);
    if (pub) return pub;
    return presignGet(env, input.key, MAX_PRESIGN_SECONDS);
  }
  if (input.url && /^https?:\/\//i.test(input.url)) return input.url;
  return null;
}

export function isOwnedKey(userId: string, key: string, prefix = 'uploads'): boolean {
  if (!key.startsWith(`${prefix}/${userId}/`)) return false;
  if (key.includes('..') || key.includes('\\')) return false;
  return /^[A-Za-z0-9/_.-]+$/.test(key);
}

export function extensionFor(contentType: string): string {
  switch (contentType) {
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'video/quicktime':
      return 'mov';
    case 'video/webm':
      return 'webm';
    case 'video/mp4':
      return 'mp4';
    case 'image/jpeg':
    default:
      return 'jpg';
  }
}

export async function deleteObject(env: Bindings, key: string): Promise<void> {
  try {
    await env.MEDIA.delete(key);
  } catch {
    // Lifecycle rules remain the source of truth; deletion is best effort.
  }
}

export type UploadTokenPayload = {
  key: string;
  userId: string;
  videoId?: string;
  kind?: string;
  exp: number;
};

export async function signUploadToken(
  secret: string,
  payload: UploadTokenPayload,
): Promise<string> {
  const body = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await hmacSha256Hex(secret, body);
  return `${body}.${signature}`;
}

export async function verifyUploadToken(
  secret: string,
  token: string,
): Promise<UploadTokenPayload | null> {
  const [body, signature] = token.split('.');
  if (!body || !signature) return null;
  const expected = await hmacSha256Hex(secret, body);
  if (!(await constantTimeEqual(signature, expected))) return null;
  try {
    const payload = JSON.parse(
      new TextDecoder().decode(base64UrlDecode(body)),
    ) as UploadTokenPayload;
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}
