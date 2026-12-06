import { Hono } from 'hono';
import { z } from 'zod';
import type { Bindings, Variables } from '../types';
import { requireAuth } from '../lib/auth';
import { AppError, parseWith, readJson } from '../lib/http';
import {
  connectUrl,
  defaultProvider,
  disconnectSocialAccount,
  getSocialAccount,
  getSocialAccounts,
  isSocialPlatform,
  syncSocialAccounts,
} from '../lib/social';

type AppEnv = { Bindings: Bindings; Variables: Variables };

export const socialRoutes = new Hono<AppEnv>();

socialRoutes.get('/providers', requireAuth, async (c) => {
  return c.json({
    provider: defaultProvider(c.env),
    platforms: ['tiktok', 'instagram', 'facebook'],
    configured: {
      postpeer: Boolean(c.env.POSTPEER_API_KEY),
      bundle: Boolean(c.env.BUNDLE_API_KEY),
    },
  });
});

socialRoutes.get('/accounts', requireAuth, async (c) => {
  const accounts = await getSocialAccounts(c.env, c.get('user').id);
  return c.json({ accounts, provider: defaultProvider(c.env) });
});

const connectSchema = z.object({
  platform: z.string().min(1),
  provider: z.enum(['postpeer', 'bundle']).optional(),
});

socialRoutes.post('/connect', requireAuth, async (c) => {
  const user = c.get('user');
  const body = parseWith(connectSchema, await readJson(c));
  if (!isSocialPlatform(body.platform)) {
    throw new AppError(400, 'Unsupported platform. Choose TikTok, Instagram or Facebook.', 'INVALID_PLATFORM');
  }
  const result = await connectUrl(c.env, user, body.platform, body.provider);
  return c.json(result);
});

socialRoutes.post('/sync', requireAuth, async (c) => {
  const body = parseWith(
    z.object({ provider: z.enum(['postpeer', 'bundle']).optional() }),
    await readJson(c),
  );
  const user = c.get('user');
  const accounts = await syncSocialAccounts(c.env, user, body.provider);
  const all = await getSocialAccounts(c.env, user.id);
  return c.json({ synced: accounts.length, accounts: all });
});

socialRoutes.delete('/accounts/:id', requireAuth, async (c) => {
  const account = await getSocialAccount(c.env, c.get('user').id, c.req.param('id'));
  if (!account) throw new AppError(404, 'Account not found.', 'ACCOUNT_NOT_FOUND');
  await disconnectSocialAccount(c.env, account);
  return c.json({ ok: true });
});
