'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { VideoCard } from '@/components/video-card';
import { Alert, Button, Field, Spinner } from '@/components/ui';
import { UploadBox, type UploadValue } from '@/components/upload-box';
import { api, ApiError, modeDescription, modeLabel, statusLabel } from '@/lib/api';
import type { Video, VideoMode } from '@/lib/types';

const MODES: Array<{ id: VideoMode; credits: number }> = [
  { id: '1min_ad', credits: 10 },
  { id: 'app_demo_mobile', credits: 12 },
  { id: 'app_demo_desktop', credits: 12 },
  { id: '5min_story', credits: 60 },
];

const VOICES = [
  { id: 'sw-TZ-DaudiNeural', label: 'Daudi', note: 'Male voice · sw-TZ' },
  { id: 'sw-TZ-RehemaNeural', label: 'Rehema', note: 'Female voice · sw-TZ' },
];

export default function StudioPage() {
  const { user, refresh } = useAuth();
  const [mode, setMode] = useState<VideoMode>('1min_ad');
  const [prompt, setPrompt] = useState('');
  const [voice, setVoice] = useState('sw-TZ-DaudiNeural');
  const [avatar, setAvatar] = useState<UploadValue>(null);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [screen, setScreen] = useState<UploadValue>(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [activeVideo, setActiveVideo] = useState<Video | null>(null);

  const needsScreen = mode === 'app_demo_mobile' || mode === 'app_demo_desktop';
  const cost = useMemo(() => MODES.find((item) => item.id === mode)?.credits ?? 10, [mode]);
  const balance = user?.credits ?? 0;

  useEffect(() => {
    if (!activeVideo || activeVideo.status === 'ready' || activeVideo.status === 'failed') return;
    const timer = window.setInterval(async () => {
      try {
        const data = await api<{ video: Video }>(`/api/videos/${activeVideo.id}`);
        setActiveVideo(data.video);
        if (data.video.status === 'ready') void refresh();
      } catch {
        // transient network error; keep polling
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [activeVideo?.id, activeVideo?.status, refresh]);

  async function submit() {
    setError('');
    if (prompt.trim().length < 10) {
      setError('Write at least 10 characters.');
      return;
    }
    if (!avatar && !avatarUrl.trim()) {
      setError('Upload a Master Avatar or enter an image URL.');
      return;
    }
    if (needsScreen && !screen) {
      setError('This mode requires a screen recording.');
      return;
    }
    if (balance < cost) {
      setError(`Not enough credits. You need ${cost} credits.`);
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        prompt: prompt.trim(),
        mode,
        voice,
        avatar_key: avatar?.key,
        avatar_url: avatarUrl.trim() || undefined,
        screen_key: screen?.key,
        client_request_id: crypto.randomUUID(),
      };
      const data = await api<{ video: Video }>('/api/videos', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setActiveVideo(data.video);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to start rendering.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mint-300">Studio</p>
        <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-white">
          Create a new video
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-white/45">
          Choose a mode, write your idea, and the system will write the script,
          generate the voice, sync the avatar and add captions.
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.35fr_1fr]">
        <div className="space-y-5">
          <div>
            <p className="label">Video type</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {MODES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setMode(item.id)}
                  className={`rounded-2xl border p-4 text-left transition ${
                    mode === item.id
                      ? 'border-mint-400/50 bg-mint-400/10'
                      : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-white">{modeLabel(item.id)}</span>
                    <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] text-white/45">
                      {item.credits} cr
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-white/40">
                    {modeDescription(item.id)}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <Field label="Video description" hint="Example: Advertise our POS app to the women selling vegetables in Kariakoo. A 1-minute video, Rehema's voice.">
            <textarea
              className="input min-h-[130px] resize-y"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              maxLength={4000}
              placeholder="Describe your idea..."
            />
            <p className="mt-2 text-right text-[11px] text-white/25">{prompt.length}/4000</p>
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Voice">
              <div className="space-y-2">
                {VOICES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setVoice(item.id)}
                    className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition ${
                      voice === item.id
                        ? 'border-mint-400/40 bg-mint-400/10'
                        : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.04]'
                    }`}
                  >
                    <span>
                      <span className="block text-xs font-semibold text-white">{item.label}</span>
                      <span className="block text-[10px] text-white/35">{item.note}</span>
                    </span>
                    {voice === item.id ? (
                      <span className="h-2 w-2 rounded-full bg-mint-300" />
                    ) : null}
                  </button>
                ))}
              </div>
            </Field>

            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
              <p className="label">Summary</p>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between text-white/45">
                  <span>Mode</span>
                  <span className="text-white/75">{modeLabel(mode)}</span>
                </div>
                <div className="flex justify-between text-white/45">
                  <span>Cost</span>
                  <span className="font-semibold text-sun-300">{cost} credits</span>
                </div>
                <div className="flex justify-between text-white/45">
                  <span>Balance</span>
                  <span className="text-white/75">{balance.toLocaleString()}</span>
                </div>
                <div className="flex justify-between border-t border-white/10 pt-2 text-white/45">
                  <span>Remaining</span>
                  <span className={balance >= cost ? 'text-mint-300' : 'text-red-300'}>
                    {(balance - cost).toLocaleString()}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <UploadBox
            label="Master Avatar"
            hint="One clear face photo. JPG, PNG or WebP up to 15MB."
            kind="avatar"
            accept="image/jpeg,image/png,image/webp"
            value={avatar}
            onChange={setAvatar}
            preview="image"
          />

          <Field
            label="Or use an avatar URL (optional)"
            hint="If the image is already on a CDN or your website."
          >
            <input
              className="input"
              type="url"
              value={avatarUrl}
              onChange={(event) => setAvatarUrl(event.target.value)}
              placeholder="https://example.com/avatar.jpg"
              disabled={Boolean(avatar)}
            />
          </Field>

          {needsScreen ? (
            <UploadBox
              label="Screen recording"
              hint={
                mode === 'app_demo_desktop'
                  ? 'Record your desktop (16:9), 15–30 seconds. It will be placed in the top 60%.'
                  : 'Record your phone (9:16), 15–30 seconds. It will be placed in a phone frame.'
              }
              kind="screen"
              accept="video/mp4,video/quicktime,video/webm"
              value={screen}
              onChange={setScreen}
              preview="video"
            />
          ) : null}

          {error ? <Alert tone="error">{error}</Alert> : null}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button
              size="lg"
              loading={submitting}
              onClick={() => void submit()}
              disabled={balance < cost}
            >
              Create video ({cost} credits)
            </Button>
            {balance < cost ? (
              <Link href="/dashboard/credits" className="text-sm font-semibold text-sun-300 hover:text-sun-200">
                Buy credits →
              </Link>
            ) : (
              <p className="text-xs text-white/30">
                Rendering may take 3–8 minutes. You can close the page.
              </p>
            )}
          </div>
        </div>

        <aside className="space-y-5">
          <div className="card p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-mint-300">
              Current video
            </p>
            {activeVideo ? (
              <div className="mt-4 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-white">{modeLabel(activeVideo.mode)}</p>
                    <p className="text-xs text-white/35">ID: {activeVideo.id.slice(0, 14)}…</p>
                  </div>
                  <span className="pill border-sun-400/30 bg-sun-400/10 text-sun-200">
                    {statusLabel(activeVideo.status)}
                  </span>
                </div>
                {activeVideo.status !== 'ready' && activeVideo.status !== 'failed' ? (
                  <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
                    <Spinner className="h-5 w-5 text-mint-300" />
                    <div>
                      <p className="text-sm text-white/70">{statusLabel(activeVideo.status)}...</p>
                      <p className="text-xs text-white/35">
                        We are creating the script, voice, lip-sync and captions.
                      </p>
                    </div>
                  </div>
                ) : null}
                {activeVideo.script ? (
                  <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
                    <p className="text-[10px] uppercase tracking-wider text-white/30">Script</p>
                    <p className="mt-2 line-clamp-5 text-xs leading-relaxed text-white/55">
                      {activeVideo.script.script}
                    </p>
                  </div>
                ) : null}
                {activeVideo.status === 'ready' ? (
                  <VideoCard video={activeVideo} onChanged={() => void refresh()} />
                ) : null}
                {activeVideo.status === 'failed' ? (
                  <Alert tone="error">
                    {activeVideo.error || 'Rendering failed. Credits were refunded.'}
                  </Alert>
                ) : null}
              </div>
            ) : (
              <div className="mt-4 rounded-2xl border border-dashed border-white/10 p-6 text-center">
                <p className="text-sm text-white/45">
                  Your video will appear here once you click “Create video”.
                </p>
              </div>
            )}
          </div>

          <div className="card p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sun-300">
              Tips for the best results
            </p>
            <ul className="mt-3 space-y-3 text-xs leading-relaxed text-white/45">
              <li>• Use a clear face photo with good lighting and no large glasses.</li>
              <li>• Start with a hook: “Many Tanzanians lose money on...”</li>
              <li>• For app demos, record only 3–5 steps; do not show real customer data.</li>
              <li>• Split a 5-minute video into 5 scenes; each scene should have one idea.</li>
            </ul>
          </div>

          <div className="card border-white/10 p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/45">
              Cost
            </p>
            <p className="mt-2 text-sm text-white/60">
              1-minute video = 10 credits · App demo = 12 · 5-minute story = 60.
            </p>
            <p className="mt-2 text-xs text-white/30">
              Your balance: {balance} credits
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
