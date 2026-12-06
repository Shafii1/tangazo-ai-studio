import type { Bindings, SocialAccountRow, UserRow } from '../types';
import { errorMessage, id, nowIso, platformLabel } from './util';

export const SOCIAL_PLATFORMS = ['tiktok', 'instagram', 'facebook'] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];
export type SocialProviderName = 'postpeer' | 'bundle';

export class SocialError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly retryable = false,
  ) {
    super(message);
  }
}

export function isSocialPlatform(value: string): value is SocialPlatform {
  return (SOCIAL_PLATFORMS as readonly string[]).includes(value);
}

export function defaultProvider(env: Bindings): SocialProviderName {
  return env.SOCIAL_PROVIDER === 'bundle' ? 'bundle' : 'postpeer';
}

async function readError(res: Response): Promise<string> {
  const text = await res.text();
  try {
    const json = JSON.parse(text) as { message?: string; error?: string };
    return json.message || json.error || text.slice(0, 400);
  } catch {
    return text.slice(0, 400);
  }
}

async function upsertAccount(
  env: Bindings,
  userId: string,
  account: {
    provider: SocialProviderName;
    platform: SocialPlatform;
    externalProfileId: string;
    username?: string | null;
    displayName?: string | null;
    avatarUrl?: string | null;
    teamId?: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<SocialAccountRow> {
  const existing = await env.DB.prepare(
    `SELECT * FROM social_accounts
     WHERE user_id = ? AND provider = ? AND platform = ? AND external_profile_id = ?`,
  )
    .bind(userId, account.provider, account.platform, account.externalProfileId)
    .first<SocialAccountRow>();

  if (existing) {
    await env.DB.prepare(
      `UPDATE social_accounts
       SET external_username = ?, display_name = ?, avatar_url = ?, team_id = ?,
           status = 'active', metadata_json = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(
        account.username ?? existing.external_username,
        account.displayName ?? existing.display_name,
        account.avatarUrl ?? existing.avatar_url,
        account.teamId ?? existing.team_id,
        account.metadata ? JSON.stringify(account.metadata) : existing.metadata_json,
        nowIso(),
        existing.id,
      )
      .run();
    return { ...existing, status: 'active' };
  }

  const row: SocialAccountRow = {
    id: id('soc'),
    user_id: userId,
    provider: account.provider,
    platform: account.platform,
    external_profile_id: account.externalProfileId,
    external_username: account.username ?? null,
    display_name: account.displayName ?? null,
    avatar_url: account.avatarUrl ?? null,
    team_id: account.teamId ?? null,
    status: 'active',
    metadata_json: account.metadata ? JSON.stringify(account.metadata) : null,
    created_at: nowIso(),
    updated_at: nowIso(),
  };

  await env.DB.prepare(
    `INSERT INTO social_accounts
      (id, user_id, provider, platform, external_profile_id, external_username,
       display_name, avatar_url, team_id, status, metadata_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
  )
    .bind(
      row.id,
      row.user_id,
      row.provider,
      row.platform,
      row.external_profile_id,
      row.external_username,
      row.display_name,
      row.avatar_url,
      row.team_id,
      row.metadata_json,
      row.created_at,
      row.updated_at,
    )
    .run();

  return row;
}

// ---------------------------------------------------------------------------
// PostPeer
// ---------------------------------------------------------------------------

const POSTPEER_BASE = 'https://api.postpeer.dev/v1';

async function postpeerFetch(
  env: Bindings,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  if (!env.POSTPEER_API_KEY) throw new SocialError('POSTPEER_API_KEY is not configured', 500);
  const res = await fetch(`${POSTPEER_BASE}${path}`, {
    ...init,
    headers: {
      'x-access-key': env.POSTPEER_API_KEY,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(25_000),
  });
  return res;
}

async function ensurePostPeerProfile(env: Bindings, user: UserRow): Promise<string> {
  if (user.postpeer_profile_id) return user.postpeer_profile_id;
  const res = await postpeerFetch(env, '/profiles', {
    method: 'POST',
    body: JSON.stringify({ name: (user.name || user.email).slice(0, 80) }),
  });
  if (!res.ok) {
    throw new SocialError(`PostPeer profile: ${await readError(res)}`, res.status);
  }
  const json = (await res.json()) as { profile?: { id?: string } };
  const profileId = json.profile?.id;
  if (!profileId) throw new SocialError('PostPeer did not return profile id', 502);
  await env.DB.prepare('UPDATE users SET postpeer_profile_id = ?, updated_at = ? WHERE id = ?')
    .bind(profileId, nowIso(), user.id)
    .run();
  return profileId;
}

async function postpeerConnectUrl(
  env: Bindings,
  user: UserRow,
  platform: SocialPlatform,
): Promise<string> {
  const profileId = await ensurePostPeerProfile(env, user);
  const res = await postpeerFetch(
    env,
    `/connect/${platform}?profileId=${encodeURIComponent(profileId)}`,
    { method: 'GET' },
  );
  if (!res.ok) {
    throw new SocialError(`PostPeer connect: ${await readError(res)}`, res.status);
  }
  const json = (await res.json()) as { url?: string };
  if (!json.url) throw new SocialError('PostPeer did not return OAuth URL', 502);
  return json.url;
}

async function postpeerSync(env: Bindings, user: UserRow): Promise<SocialAccountRow[]> {
  const profileId = await ensurePostPeerProfile(env, user);
  const res = await postpeerFetch(
    env,
    `/connect/integrations?profileId=${encodeURIComponent(profileId)}`,
    { method: 'GET' },
  );
  if (!res.ok) {
    throw new SocialError(`PostPeer sync: ${await readError(res)}`, res.status);
  }
  const json = (await res.json()) as {
    integrations?: Array<{
      id: string;
      platform: string;
      platformUserId?: string;
      displayName?: string;
      imageUrl?: string;
      profileId?: string;
    }>;
  };

  const accounts: SocialAccountRow[] = [];
  for (const item of json.integrations ?? []) {
    if (!isSocialPlatform(item.platform)) continue;
    accounts.push(
      await upsertAccount(env, user.id, {
        provider: 'postpeer',
        platform: item.platform,
        externalProfileId: item.id,
        username: item.platformUserId ?? null,
        displayName:
          item.displayName ||
          `${platformLabel(item.platform)}${item.platformUserId ? ` • ${item.platformUserId}` : ''}`,
        avatarUrl: item.imageUrl ?? null,
        teamId: item.profileId ?? profileId,
        metadata: item,
      }),
    );
  }
  return accounts;
}

async function postpeerDisconnect(
  env: Bindings,
  account: SocialAccountRow,
): Promise<void> {
  try {
    await postpeerFetch(env, `/connect/integrations/${account.external_profile_id}`, {
      method: 'DELETE',
    });
  } catch {
    // Local removal is enough; PostPeer cleanup is best effort.
  }
}

async function postpeerPublish(
  env: Bindings,
  account: SocialAccountRow,
  input: { caption: string; mediaUrl: string; idempotencyKey: string },
): Promise<{ externalPostId: string; externalUrl: string | null }> {
  const platformData: Record<string, unknown> = { isAiGenerated: true };
  if (account.platform === 'tiktok') {
    platformData.isAigc = true;
    platformData.privacyLevel = 'PUBLIC_TO_EVERYONE';
  }
  if (account.platform === 'facebook') {
    platformData.contentType = 'reel';
  }

  const res = await postpeerFetch(env, '/posts', {
    method: 'POST',
    body: JSON.stringify({
      content: input.caption,
      platforms: [
        {
          platform: account.platform,
          accountId: account.external_profile_id,
          platformSpecificData: platformData,
        },
      ],
      mediaItems: [{ type: 'video', url: input.mediaUrl }],
      publishNow: true,
      idempotencyKey: input.idempotencyKey,
    }),
  });

  if (!res.ok) {
    throw new SocialError(
      `PostPeer publish (${res.status}): ${await readError(res)}`,
      res.status,
      res.status === 429 || res.status >= 500,
    );
  }

  const json = (await res.json()) as {
    postId?: string;
    platforms?: Array<{ success?: boolean; platformPostUrl?: string; error?: string }>;
  };
  const platform = json.platforms?.[0];
  if (platform && platform.success === false) {
    throw new SocialError(
      `PostPeer ${account.platform}: ${platform.error || 'imefeli'}`,
      502,
      true,
    );
  }

  return {
    externalPostId: json.postId || input.idempotencyKey,
    externalUrl: platform?.platformPostUrl ?? null,
  };
}

// ---------------------------------------------------------------------------
// Bundle.social
// ---------------------------------------------------------------------------

const BUNDLE_BASE = 'https://api.bundle.social/api/v1';

const BUNDLE_TYPE: Record<SocialPlatform, string> = {
  tiktok: 'TIKTOK',
  instagram: 'INSTAGRAM',
  facebook: 'FACEBOOK',
};

async function bundleFetch(
  env: Bindings,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  if (!env.BUNDLE_API_KEY) throw new SocialError('BUNDLE_API_KEY is not configured', 500);
  return fetch(`${BUNDLE_BASE}${path}`, {
    ...init,
    headers: {
      'x-api-key': env.BUNDLE_API_KEY,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(25_000),
  });
}

async function ensureBundleTeam(env: Bindings, user: UserRow): Promise<string> {
  if (user.bundle_team_id) return user.bundle_team_id;
  const res = await bundleFetch(env, '/team/', {
    method: 'POST',
    body: JSON.stringify({ name: `Tangazo ${user.id.slice(-8)}` }),
  });
  if (!res.ok) {
    throw new SocialError(`Bundle team: ${await readError(res)}`, res.status);
  }
  const json = (await res.json()) as { id?: string };
  if (!json.id) throw new SocialError('Bundle did not return team id', 502);
  await env.DB.prepare('UPDATE users SET bundle_team_id = ?, updated_at = ? WHERE id = ?')
    .bind(json.id, nowIso(), user.id)
    .run();
  return json.id;
}

async function bundleConnectUrl(
  env: Bindings,
  user: UserRow,
  platform: SocialPlatform,
): Promise<string> {
  const teamId = await ensureBundleTeam(env, user);
  const redirectUrl = `${(env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '')}/dashboard/social?connected=${platform}`;
  const res = await bundleFetch(env, '/social-account/connect', {
    method: 'POST',
    body: JSON.stringify({
      type: BUNDLE_TYPE[platform],
      teamId,
      redirectUrl,
    }),
  });
  if (!res.ok) {
    throw new SocialError(`Bundle connect: ${await readError(res)}`, res.status);
  }
  const json = (await res.json()) as { url?: string };
  if (!json.url) throw new SocialError('Bundle did not return OAuth URL', 502);
  return json.url;
}

async function bundleSync(env: Bindings, user: UserRow): Promise<SocialAccountRow[]> {
  const teamId = await ensureBundleTeam(env, user);
  const accounts: SocialAccountRow[] = [];

  for (const platform of SOCIAL_PLATFORMS) {
    const res = await bundleFetch(
      env,
      `/social-account/by-type?type=${BUNDLE_TYPE[platform]}&teamId=${encodeURIComponent(teamId)}`,
      { method: 'GET' },
    );
    if (res.status === 404) continue;
    if (!res.ok) continue;
    const json = (await res.json()) as {
      id?: string;
      type?: string;
      username?: string | null;
      displayName?: string | null;
      avatarUrl?: string | null;
      externalId?: string | null;
    };
    if (!json.id) continue;
    accounts.push(
      await upsertAccount(env, user.id, {
        provider: 'bundle',
        platform,
        externalProfileId: json.id,
        username: json.username ?? null,
        displayName: json.displayName ?? platformLabel(platform),
        avatarUrl: json.avatarUrl ?? null,
        teamId,
        metadata: json as Record<string, unknown>,
      }),
    );
  }

  return accounts;
}

async function bundleDisconnect(env: Bindings, account: SocialAccountRow): Promise<void> {
  if (!account.team_id) return;
  try {
    await bundleFetch(env, '/social-account/disconnect', {
      method: 'DELETE',
      body: JSON.stringify({
        type: BUNDLE_TYPE[account.platform],
        teamId: account.team_id,
      }),
    });
  } catch {
    // best effort
  }
}

async function bundlePublish(
  env: Bindings,
  account: SocialAccountRow,
  input: { caption: string; mediaUrl: string; idempotencyKey: string },
): Promise<{ externalPostId: string; externalUrl: string | null }> {
  if (!account.team_id) throw new SocialError('Bundle team is missing', 500);
  const type = BUNDLE_TYPE[account.platform];

  const uploadRes = await bundleFetch(env, '/upload/from-url', {
    method: 'POST',
    body: JSON.stringify({ teamId: account.team_id, url: input.mediaUrl }),
  });
  if (!uploadRes.ok) {
    throw new SocialError(
      `Bundle upload (${uploadRes.status}): ${await readError(uploadRes)}`,
      uploadRes.status,
      uploadRes.status === 429 || uploadRes.status >= 500,
    );
  }
  const upload = (await uploadRes.json()) as { id?: string };
  if (!upload.id) throw new SocialError('Bundle did not return upload id', 502);

  const platformData: Record<string, unknown> = {
    text: input.caption,
    uploadIds: [upload.id],
    isAiGenerated: true,
  };
  if (account.platform === 'instagram') platformData.type = 'REEL';
  if (account.platform === 'facebook') platformData.type = 'REEL';
  if (account.platform === 'tiktok') platformData.type = 'VIDEO';

  const res = await bundleFetch(env, '/post/', {
    method: 'POST',
    body: JSON.stringify({
      teamId: account.team_id,
      title: input.caption.slice(0, 80),
      referenceKey: input.idempotencyKey.slice(0, 128),
      socialAccountTypes: [type],
      data: { [type]: platformData },
      // No status/postDate => publish immediately.
    }),
  });

  if (!res.ok) {
    throw new SocialError(
      `Bundle publish (${res.status}): ${await readError(res)}`,
      res.status,
      res.status === 429 || res.status >= 500,
    );
  }

  const json = (await res.json()) as {
    id?: string;
    platformPostUrl?: string;
    postId?: string;
  };
  return {
    externalPostId: json.id || json.postId || input.idempotencyKey,
    externalUrl: json.platformPostUrl ?? null,
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function connectUrl(
  env: Bindings,
  user: UserRow,
  platform: SocialPlatform,
  provider = defaultProvider(env),
): Promise<{ url: string; provider: SocialProviderName }> {
  if (provider === 'bundle') {
    return { url: await bundleConnectUrl(env, user, platform), provider: 'bundle' };
  }
  return { url: await postpeerConnectUrl(env, user, platform), provider: 'postpeer' };
}

export async function syncSocialAccounts(
  env: Bindings,
  user: UserRow,
  provider = defaultProvider(env),
): Promise<SocialAccountRow[]> {
  if (provider === 'bundle') return bundleSync(env, user);
  return postpeerSync(env, user);
}

export async function getSocialAccounts(
  env: Bindings,
  userId: string,
): Promise<SocialAccountRow[]> {
  const result = await env.DB.prepare(
    `SELECT * FROM social_accounts WHERE user_id = ? AND status = 'active'
     ORDER BY created_at DESC`,
  )
    .bind(userId)
    .all<SocialAccountRow>();
  return result.results ?? [];
}

export async function getSocialAccount(
  env: Bindings,
  userId: string,
  accountId: string,
): Promise<SocialAccountRow | null> {
  return env.DB.prepare('SELECT * FROM social_accounts WHERE id = ? AND user_id = ?')
    .bind(accountId, userId)
    .first<SocialAccountRow>();
}

export async function disconnectSocialAccount(
  env: Bindings,
  account: SocialAccountRow,
): Promise<void> {
  if (account.provider === 'bundle') await bundleDisconnect(env, account);
  else await postpeerDisconnect(env, account);
  await env.DB.prepare(
    `UPDATE social_accounts SET status = 'disconnected', updated_at = ? WHERE id = ?`,
  )
    .bind(nowIso(), account.id)
    .run();
}

export async function publishVideo(
  env: Bindings,
  account: SocialAccountRow,
  input: { caption: string; mediaUrl: string; idempotencyKey: string },
): Promise<{ externalPostId: string; externalUrl: string | null }> {
  try {
    if (account.provider === 'bundle') {
      return await bundlePublish(env, account, input);
    }
    return await postpeerPublish(env, account, input);
  } catch (err) {
    if (err instanceof SocialError) throw err;
    throw new SocialError(
      `Social publish: ${errorMessage(err)}`,
      502,
      true,
    );
  }
}
