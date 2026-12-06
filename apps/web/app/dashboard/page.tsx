'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { Alert, Button, EmptyState, Spinner, Stat } from '@/components/ui';
import { VideoCard } from '@/components/video-card';
import { api, ApiError, platformLabel, statusLabel, statusTone, timeAgo } from '@/lib/api';
import type { DashboardData } from '@/lib/types';

export default function DashboardPage() {
  const { user, refresh } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const result = await api<DashboardData>('/api/dashboard');
      setData(result);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load the dashboard.');
    } finally {
      setLoading(false);
    }
  }, [refresh]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center gap-3 text-sm text-white/45">
        <Spinner className="h-5 w-5" /> Loading dashboard...
      </div>
    );
  }

  const stats = data?.stats;

  return (
    <div className="space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mint-300">
            Dashboard
          </p>
          <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-white">
            Hello, {user?.name?.split(' ')[0] || 'entrepreneur'} 👋
          </h2>
          <p className="mt-1 text-sm text-white/45">
            Here you can see your studio&apos;s momentum and what&apos;s next.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/studio">
            <Button size="md">Create video</Button>
          </Link>
          <Link href="/dashboard/credits">
            <Button size="md" variant="secondary">Buy credits</Button>
          </Link>
        </div>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Credits remaining"
          value={(data?.balance ?? 0).toLocaleString()}
          hint={`≈ ${Math.floor((data?.balance ?? 0) / 10)} one-minute videos`}
          icon={
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <ellipse cx="12" cy="6" rx="7" ry="3" />
              <path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
              <path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
            </svg>
          }
        />
        <Stat
          label="Ready videos"
          value={stats?.videos.ready ?? 0}
          hint={`${stats?.videos.total ?? 0} total`}
          icon={
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <rect x="3" y="5" width="18" height="14" rx="3" />
              <path d="M10 9.5l5 2.5-5 2.5v-5z" fill="currentColor" stroke="none" />
            </svg>
          }
        />
        <Stat
          label="Rendering"
          value={stats?.videos.processing ?? 0}
          hint="They will appear here when finished"
          icon={
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M12 3a9 9 0 109 9" />
              <path d="M12 7v5l3 2" />
            </svg>
          }
        />
        <Stat
          label="Social"
          value={stats?.social_accounts ?? 0}
          hint={`${stats?.schedules ?? 0} active schedules`}
          icon={
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="6" cy="12" r="2.5" />
              <circle cx="18" cy="6" r="2.5" />
              <circle cx="18" cy="18" r="2.5" />
              <path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6" />
            </svg>
          }
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.45fr_1fr]">
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold text-white">Recent videos</h3>
            <Link href="/dashboard/library" className="text-xs font-medium text-mint-300 hover:text-mint-200">
              View all →
            </Link>
          </div>
          {data?.videos.length ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {data.videos.slice(0, 3).map((video) => (
                <VideoCard key={video.id} video={video} onChanged={() => void load()} />
              ))}
            </div>
          ) : (
            <EmptyState
              title="No videos yet"
              description="Start with a 1-minute ad. Choose an avatar, write your idea, and the system does the rest."
              action={
                <Link href="/dashboard/studio">
                  <Button>Create your first video</Button>
                </Link>
              }
            />
          )}
        </section>

        <aside className="space-y-6">
          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Recent posts</h3>
              <Link href="/dashboard/schedules" className="text-xs text-mint-300 hover:text-mint-200">
                Schedules →
              </Link>
            </div>
            {data?.posts.length ? (
              <div className="mt-4 space-y-3">
                {data.posts.slice(0, 5).map((post) => (
                  <div key={post.id} className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-white/80">
                        {post.display_name || platformLabel(post.platform)}
                      </p>
                      <p className="text-[11px] text-white/35">{timeAgo(post.created_at)}</p>
                    </div>
                    <span className={`pill ${statusTone(post.status)}`}>{statusLabel(post.status)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-4 text-xs leading-relaxed text-white/40">
                You have not posted any videos yet. Connect an account, then use “Post Now” on any video.
              </p>
            )}
          </section>

          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Credit transactions</h3>
              <Link href="/dashboard/credits" className="text-xs text-mint-300 hover:text-mint-200">
                More →
              </Link>
            </div>
            {data?.ledger.length ? (
              <div className="mt-4 space-y-3">
                {data.ledger.map((entry) => (
                  <div key={entry.id} className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-white/75">
                        {entry.kind === 'topup'
                          ? 'Credit purchase'
                          : entry.kind === 'signup_bonus'
                            ? 'Signup bonus'
                            : entry.kind === 'video_debit'
                              ? 'Video generation'
                              : entry.kind === 'post_debit'
                                ? 'Social post'
                                : entry.kind === 'refund'
                                  ? 'Refund'
                                  : entry.kind}
                      </p>
                      <p className="text-[11px] text-white/30">{timeAgo(entry.created_at)}</p>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        entry.delta > 0 ? 'text-mint-300' : 'text-white/45'
                      }`}
                    >
                      {entry.delta > 0 ? '+' : ''}
                      {entry.delta}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-4 text-xs text-white/40">No transactions yet.</p>
            )}
          </section>

          <section className="card border-sun-400/20 bg-sun-400/[0.04] p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sun-300">
              Tip
            </p>
            <p className="mt-2 text-sm leading-relaxed text-white/55">
              Videos are stored for 14 days. Download your copy early, especially
              if you use it for paid ads.
            </p>
            <p className="mt-2 text-xs text-white/30">
              Balance: {data?.balance ?? 0} credits
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
