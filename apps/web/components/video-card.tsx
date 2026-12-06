'use client';

import { useState } from 'react';
import { api, apiUrl, cn, formatDate, modeLabel, statusLabel, statusTone, timeAgo } from '@/lib/api';
import type { Video } from '@/lib/types';
import { Badge, Button, Modal, Spinner } from '@/components/ui';
import { PostModal } from '@/components/post-modal';

function absoluteUrl(value: string | null): string | null {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return apiUrl(value);
}

const POSTER = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280" viewBox="0 0 720 1280">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#10251c"/>
        <stop offset="1" stop-color="#050d09"/>
      </linearGradient>
    </defs>
    <rect width="720" height="1280" fill="url(#g)"/>
    <circle cx="360" cy="590" r="86" fill="#55ddaa" opacity="0.12"/>
    <circle cx="360" cy="590" r="58" fill="#55ddaa" opacity="0.18"/>
    <path d="M342 562l64 28-64 28z" fill="#8df0c4"/>
    <text x="360" y="760" text-anchor="middle" font-family="Arial, sans-serif" font-size="26" letter-spacing="6" fill="#ffffff" opacity="0.55">TANGAZO AI</text>
  </svg>`,
)}`;

export function VideoCard({
  video,
  onChanged,
}: {
  video: Video;
  onChanged?: () => void;
}) {
  const [postOpen, setPostOpen] = useState(false);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const mediaUrl = absoluteUrl(video.video_url);
  const downloadUrl = absoluteUrl(video.download_url);

  async function remove() {
    if (!window.confirm('Are you sure you want to delete this video? This action cannot be undone.')) {
      return;
    }
    setDeleting(true);
    setError('');
    try {
      await api(`/api/videos/${video.id}`, { method: 'DELETE' });
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <>
      <article className="card card-hover overflow-hidden">
        <div className="relative aspect-[9/13] bg-gradient-to-b from-ink-700 to-ink-950">
          {mediaUrl && video.status === 'ready' ? (
            <video
              src={mediaUrl}
              poster={POSTER}
              controls
              playsInline
              preload="metadata"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              {video.status === 'rendering' || video.status === 'scripting' || video.status === 'queued' ? (
                <>
                  <Spinner className="h-8 w-8 text-mint-300" />
                  <p className="text-sm font-medium text-white/70">{statusLabel(video.status)}...</p>
                  <p className="text-xs text-white/35">
                    The video may take 3–8 minutes. You can close the page.
                  </p>
                </>
              ) : (
                <>
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/10 text-red-300">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                      <path d="M12 9v4M12 17h.01" />
                      <path d="M10.3 3.9L2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" />
                    </svg>
                  </span>
                  <p className="text-sm font-medium text-white/70">{statusLabel(video.status)}</p>
                  <p className="line-clamp-3 text-xs text-white/35">{video.error || video.prompt}</p>
                </>
              )}
            </div>
          )}
          <div className="absolute left-3 top-3 flex items-center gap-2">
            <Badge className={statusTone(video.status)}>{statusLabel(video.status)}</Badge>
          </div>
          <div className="absolute right-3 top-3 rounded-full bg-black/50 px-2.5 py-1 text-[10px] font-medium text-white/70 backdrop-blur">
            {video.duration_seconds >= 300 ? '5:00' : '1:00'}
          </div>
        </div>

        <div className="p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-white">
                {video.script?.title || modeLabel(video.mode)}
              </h3>
              <p className="mt-0.5 text-[11px] text-white/35">
                {modeLabel(video.mode)} · {timeAgo(video.created_at)}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-white/5 px-2 py-1 text-[10px] text-white/45">
              {video.credits_cost} cr
            </span>
          </div>

          {error ? <p className="mt-2 text-xs text-red-300">{error}</p> : null}

          <div className="mt-4 flex flex-wrap gap-2">
            {downloadUrl && video.status === 'ready' ? (
              <a
                href={downloadUrl}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-mint-400 px-3 text-xs font-semibold text-ink-950 transition hover:bg-mint-300"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
                </svg>
                Download
              </a>
            ) : null}
            {video.status === 'ready' ? (
              <Button size="sm" variant="secondary" onClick={() => setPostOpen(true)}>
                Post
              </Button>
            ) : null}
            <Button size="sm" variant="ghost" onClick={() => setScriptOpen(true)}>
              Script
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto text-red-300/70 hover:bg-red-500/10 hover:text-red-200"
              onClick={() => void remove()}
              loading={deleting}
            >
              Delete
            </Button>
          </div>
          <p className="mt-3 text-[10px] text-white/25">
            {video.expires_at
              ? `Available until ${formatDate(video.expires_at)}`
              : `Created ${formatDate(video.created_at)}`}
          </p>
        </div>
      </article>

      <PostModal
        video={video}
        open={postOpen}
        onClose={() => setPostOpen(false)}
        onDone={onChanged}
      />

      <Modal
        open={scriptOpen}
        onClose={() => setScriptOpen(false)}
        title="Script and caption"
        wide
      >
        {video.script ? (
          <div className="space-y-5">
            <div>
              <p className="label">Title</p>
              <p className="text-sm font-medium text-white">{video.script.title}</p>
            </div>
            <div>
              <p className="label">Script</p>
              <div className="max-h-56 overflow-y-auto rounded-2xl border border-white/10 bg-ink-900/70 p-4 text-sm leading-relaxed text-white/65 whitespace-pre-wrap">
                {video.script.script}
              </div>
            </div>
            <div>
              <p className="label">Scenes</p>
              <div className="space-y-2">
                {video.script.scenes.map((scene) => (
                  <div key={scene.index} className="rounded-2xl border border-white/10 bg-white/[0.02] p-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs font-semibold text-mint-300">Scene {scene.index + 1}</p>
                      <span className="text-[10px] text-white/30">{scene.duration_seconds}s</span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-white/55">{scene.narration}</p>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <p className="label">Caption</p>
              <p className="text-sm leading-relaxed text-white/65 whitespace-pre-wrap">
                {video.caption}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {video.hashtags.map((tag) => (
                <span key={tag} className="rounded-full bg-mint-400/10 px-2.5 py-1 text-xs text-mint-200">
                  {tag}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm text-white/45">The script is not ready yet.</p>
        )}
      </Modal>
    </>
  );
}
