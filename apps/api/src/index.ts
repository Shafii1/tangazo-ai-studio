import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Bindings, Variables } from './types';
import { AppError } from './lib/http';
import { SocialError } from './lib/social';
import { authRoutes } from './routes/auth';
import { creditRoutes } from './routes/credits';
import { dashboardRoutes } from './routes/dashboard';
import { scheduleRoutes } from './routes/schedules';
import { socialRoutes } from './routes/social';
import { uploadRoutes } from './routes/uploads';
import { videoRoutes } from './routes/videos';
import { webhookRoutes } from './routes/webhooks';
import { internalRoutes } from './routes/internal';
import { dispatchDuePosts, processDueSchedules } from './lib/schedule';
import { syncStaleRunPodJobs } from './lib/runpod';
import { deleteObject } from './lib/r2';
import { envInt, nowIso } from './lib/util';

type AppEnv = { Bindings: Bindings; Variables: Variables };

const app = new Hono<AppEnv>();

const PAGES_ORIGIN = 'https://tangazo-web.pages.dev';
const SW_PAGES_ORIGIN = 'https://tangazo-web-sw.pages.dev';

// `studio.sharuma.com` (English) and `sw.studio.sharuma.com` (Swahili) are
// served by their Pages projects. Worker routes proxy the static sites so the
// domains do not depend on legacy zone redirects or pending CNAME validation.
app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  if (url.hostname === 'studio.sharuma.com' || url.hostname === 'sw.studio.sharuma.com') {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      return c.text('Method Not Allowed', 405);
    }
    const origin = url.hostname === 'sw.studio.sharuma.com' ? SW_PAGES_ORIGIN : PAGES_ORIGIN;
    const target = new URL(`${origin}${url.pathname}${url.search}`);
    const headers = new Headers(c.req.raw.headers);
    headers.delete('host');
    headers.delete('cf-connecting-ip');
    const response = await fetch(target.toString(), {
      method: c.req.method,
      headers,
      redirect: 'manual',
    });
    return new Response(response.body, {
      status: response.status,
      headers: response.headers,
    });
  }
  await next();
});

function allowedOrigins(env: Bindings): string[] {
  return (env.APP_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

app.use(
  '*',
  cors({
    origin: (origin, c) => {
      const list = allowedOrigins(c.env);
      if (!origin) return list[0] ?? '';
      return list.includes(origin) ? origin : '';
    },
    credentials: true,
    allowHeaders: ['Content-Type', 'Authorization'],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    maxAge: 86_400,
  }),
);

// CSRF defence for cookie-authenticated browser requests. Server-to-server
// webhooks have no Origin header and are protected by their own signatures.
app.use('/api/*', async (c, next) => {
  const method = c.req.method;
  if (
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) &&
    !c.req.path.startsWith('/api/webhooks/')
  ) {
    const origin = c.req.header('Origin');
    if (origin && !allowedOrigins(c.env).includes(origin)) {
      return c.json({ error: 'Origin haikubaliki.', code: 'ORIGIN_NOT_ALLOWED' }, 403);
    }
  }
  await next();
});

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('X-Frame-Options', 'DENY');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
});

app.get('/', (c) =>
  c.json({
    service: 'tangazo-api',
    version: '0.1.0',
    status: 'ok',
    time: nowIso(),
  }),
);

app.get('/api/health', (c) =>
  c.json({
    ok: true,
    service: 'tangazo-api',
    time: nowIso(),
    renderer: c.env.RUNPOD_MODE || 'runpod',
    social_provider: c.env.SOCIAL_PROVIDER || 'postpeer',
  }),
);

app.route('/api/auth', authRoutes);
app.route('/api/uploads', uploadRoutes);
app.route('/api/videos', videoRoutes);
app.route('/api/social', socialRoutes);
app.route('/api/schedules', scheduleRoutes);
app.route('/api/credits', creditRoutes);
app.route('/api/dashboard', dashboardRoutes);
app.route('/api/webhooks', webhookRoutes);
app.route('/api/internal', internalRoutes);

app.notFound((c) =>
  c.json({ error: 'Route haipatikani.', code: 'NOT_FOUND' }, 404),
);

app.onError((err, c) => {
  if (err instanceof AppError) {
    return c.json(
      { error: err.message, code: err.code, details: err.details ?? null },
      err.status as 400,
    );
  }
  if (err instanceof SocialError) {
    return c.json(
      { error: err.message, code: 'SOCIAL_ERROR' },
      (err.status >= 400 && err.status < 600 ? err.status : 502) as 400,
    );
  }
  console.error('Unhandled error', err);
  return c.json(
    {
      error: 'Hitilafu ya mfumo. Jaribu tena baada ya dakika chache.',
      code: 'INTERNAL_ERROR',
    },
    500,
  );
});

async function purgeExpiredSessions(env: Bindings): Promise<void> {
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(nowIso()).run();
}

async function markExpiredVideos(env: Bindings): Promise<void> {
  await env.DB.prepare(
    `UPDATE videos
     SET status = 'expired', output_url = NULL, updated_at = ?
     WHERE status = 'ready' AND expires_at IS NOT NULL AND expires_at < ?`,
  )
    .bind(nowIso(), nowIso())
    .run();
}

async function cleanupR2Objects(env: Bindings, retentionDays: number): Promise<void> {
  if (!env.MEDIA) return;
  const cutoff = Date.now() - retentionDays * 86_400_000;
  let cursor: string | undefined;
  let deleted = 0;

  do {
    const listed = await env.MEDIA.list({ prefix: 'videos/', cursor, limit: 100 });
    for (const object of listed.objects) {
      if (object.uploaded.getTime() < cutoff) {
        await deleteObject(env, object.key);
        deleted += 1;
      }
      if (deleted >= 100) break;
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor && deleted < 100);
}

async function runCron(env: Bindings): Promise<void> {
  const now = new Date();
  const minute = now.getUTCMinutes();

  // Every minute: publish queued posts and start due schedules. Eight per
  // minute gives ~200 scheduled videos in 25 minutes while staying inside
  // Worker subrequest limits. For >500/day, move this to Cloudflare Queues.
  await dispatchDuePosts(env, 8);
  await processDueSchedules(env, 8);

  // Every 5 minutes: poll RunPod for jobs whose webhook was missed.
  if (minute % 5 === 0) {
    await syncStaleRunPodJobs(env, 8);
  }

  if (minute === 0) {
    await purgeExpiredSessions(env);
  }

  // Daily 03:00 UTC: optional belt-and-braces cleanup. Configure the R2
  // lifecycle rule as the primary retention mechanism.
  if (minute === 0 && now.getUTCHours() === 3) {
    await markExpiredVideos(env);
    if (env.CLEANUP_ENABLED === 'true') {
      await cleanupR2Objects(env, envInt(env.VIDEO_RETENTION_DAYS, 14));
    }
  }
}

export default {
  fetch: app.fetch,
  async scheduled(
    _controller: ScheduledController,
    env: Bindings,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      runCron(env).catch((err) => {
        console.error('Cron failed', err);
      }),
    );
  },
} satisfies ExportedHandler<Bindings>;
