import { Hono } from 'hono';
import type { Bindings, Variables } from '../types';
import { requireAuth } from '../lib/auth';
import { getBalance, getLedger } from '../lib/credits';
import { getSocialAccounts } from '../lib/social';
import { listPosts, listSchedules } from '../lib/schedule';
import { dashboardStats, listVideos } from '../lib/video-service';

type AppEnv = { Bindings: Bindings; Variables: Variables };

export const dashboardRoutes = new Hono<AppEnv>();

dashboardRoutes.get('/', requireAuth, async (c) => {
  const user = c.get('user');
  const [balance, stats, videos, schedules, accounts, posts, ledger] = await Promise.all([
    getBalance(c.env, user.id),
    dashboardStats(c.env, user.id),
    listVideos(c.env, user.id, { limit: 6 }),
    listSchedules(c.env, user.id),
    getSocialAccounts(c.env, user.id),
    listPosts(c.env, user.id, 6),
    getLedger(c.env, user.id, 8),
  ]);

  return c.json({
    balance,
    stats,
    videos,
    schedules: schedules.slice(0, 5),
    accounts,
    posts,
    ledger,
  });
});
