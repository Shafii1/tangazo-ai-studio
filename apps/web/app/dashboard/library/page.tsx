'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, EmptyState, Spinner } from '@/components/ui';
import { VideoCard } from '@/components/video-card';
import { api, ApiError, cn } from '@/lib/api';
import type { Video } from '@/lib/types';

const FILTERS = [
  { id: '', label: 'All' },
  { id: 'ready', label: 'Ready' },
  { id: 'rendering', label: 'Rendering' },
  { id: 'failed', label: 'Failed' },
];

export default function LibraryPage() {
  const [videos, setVideos] = useState<Video[]>([]);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = filter ? `?status=${encodeURIComponent(filter)}` : '';
      const data = await api<{ videos: Video[] }>(`/api/videos${query}`);
      setVideos(data.videos);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load videos.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-7">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mint-300">
            Library
          </p>
          <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-white">
            My videos
          </h2>
          <p className="mt-1 text-sm text-white/45">
            Preview, download and post to social media. Videos remain available for 14 days.
          </p>
        </div>
        <Link href="/dashboard/studio">
          <Button>Create new video</Button>
        </Link>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            onClick={() => setFilter(item.id)}
            className={cn(
              'rounded-full border px-4 py-2 text-xs font-medium transition',
              filter === item.id
                ? 'border-mint-400/40 bg-mint-400/10 text-mint-200'
                : 'border-white/10 bg-white/[0.02] text-white/45 hover:bg-white/[0.05] hover:text-white',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}

      {loading ? (
        <div className="flex min-h-[30vh] items-center justify-center gap-3 text-sm text-white/45">
          <Spinner className="h-5 w-5" /> Loading videos...
        </div>
      ) : videos.length === 0 ? (
        <EmptyState
          title="No videos in this filter"
          description="Start creating a new video. Your first one can be a 1-minute ad."
          action={
            <Link href="/dashboard/studio">
              <Button>Create video</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {videos.map((video) => (
            <VideoCard key={video.id} video={video} onChanged={() => void load()} />
          ))}
        </div>
      )}
    </div>
  );
}
