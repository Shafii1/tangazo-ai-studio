'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, EmptyState, Field, Spinner } from '@/components/ui';
import { UploadBox, type UploadValue } from '@/components/upload-box';
import {
  api,
  ApiError,
  formatDate,
  modeDescription,
  modeLabel,
  platformLabel,
  statusLabel,
} from '@/lib/api';
import type { Schedule, SocialAccount, Video, VideoMode } from '@/lib/types';

const MODES: Array<{ id: VideoMode; credits: number }> = [
  { id: '1min_ad', credits: 10 },
  { id: 'app_demo_mobile', credits: 12 },
  { id: 'app_demo_desktop', credits: 12 },
  { id: '5min_story', credits: 60 },
];

export default function SchedulesPage() {
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [creating, setCreating] = useState(false);

  const [mode, setMode] = useState<VideoMode>('1min_ad');
  const [prompt, setPrompt] = useState('');
  const [voice, setVoice] = useState('sw-TZ-DaudiNeural');
  const [avatar, setAvatar] = useState<UploadValue>(null);
  const [screen, setScreen] = useState<UploadValue>(null);
  const [postTime, setPostTime] = useState('10:00');
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);

  const needsScreen = mode === 'app_demo_mobile' || mode === 'app_demo_desktop';

  const load = useCallback(async () => {
    try {
      const [schedulesData, accountsData] = await Promise.all([
        api<{ schedules: Schedule[] }>('/api/schedules'),
        api<{ accounts: SocialAccount[] }>('/api/social/accounts'),
      ]);
      setSchedules(schedulesData.schedules);
      setAccounts(accountsData.accounts);
      setSelectedAccounts((current) =>
        current.length ? current : accountsData.accounts.map((account) => account.id),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load schedules.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createSchedule() {
    setError('');
    setNotice('');
    if (prompt.trim().length < 10) {
      setError('Write at least 10 characters.');
      return;
    }
    if (!avatar) {
      setError('Upload a Master Avatar for this schedule.');
      return;
    }
    if (needsScreen && !screen) {
      setError('App demo mode requires a screen recording.');
      return;
    }
    if (!selectedAccounts.length) {
      setError('Select at least one account to post to.');
      return;
    }

    setCreating(true);
    try {
      await api('/api/schedules', {
        method: 'POST',
        body: JSON.stringify({
          name: prompt.trim().slice(0, 60),
          prompt: prompt.trim(),
          mode,
          voice,
          avatar_key: avatar.key,
          screen_key: screen?.key,
          target_account_ids: selectedAccounts,
          post_time: postTime,
          timezone: 'Africa/Dar_es_Salaam',
        }),
      });
      setNotice('Schedule created. We will create the video and post it at the time you chose.');
      setPrompt('');
      setAvatar(null);
      setScreen(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create the schedule.');
    } finally {
      setCreating(false);
    }
  }

  async function toggle(schedule: Schedule) {
    try {
      const data = await api<{ schedule: Schedule }>(`/api/schedules/${schedule.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !schedule.active }),
      });
      setSchedules((current) =>
        current.map((item) => (item.id === schedule.id ? data.schedule : item)),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update the schedule.');
    }
  }

  async function runNow(schedule: Schedule) {
    setError('');
    setNotice('');
    try {
      const data = await api<{ video: Video }>(`/api/schedules/${schedule.id}/run`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setNotice(`Video ${data.video.id.slice(0, 10)}… started rendering.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to start the video.');
    }
  }

  async function postLast(schedule: Schedule) {
    setError('');
    setNotice('');
    try {
      await api(`/api/schedules/${schedule.id}/post-last`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setNotice('Posts scheduled from the latest video in this schedule.');
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to post the latest video.');
    }
  }

  async function remove(schedule: Schedule) {
    if (!window.confirm('Delete this schedule? Videos already created will not be deleted.')) return;
    try {
      await api(`/api/schedules/${schedule.id}`, { method: 'DELETE' });
      setSchedules((current) => current.filter((item) => item.id !== schedule.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete the schedule.');
    }
  }

  function toggleAccount(id: string) {
    setSelectedAccounts((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }

  return (
    <div className="space-y-7">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mint-300">
          Autopilot
        </p>
        <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-white">
          Daily schedules
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-white/45">
          Set a time and accounts. Every day we will create a new video and post
          it. Posts are staggered by a few minutes so we do not break rate limits.
        </p>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <section className="card p-5 sm:p-6">
          <h3 className="font-display text-lg font-semibold text-white">New schedule</h3>
          <div className="mt-4 space-y-5">
            <div>
              <p className="label">Video type</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {MODES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMode(item.id)}
                    className={`rounded-xl border p-3 text-left text-xs transition ${
                      mode === item.id
                        ? 'border-mint-400/40 bg-mint-400/10 text-white'
                        : 'border-white/10 bg-white/[0.02] text-white/55 hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="block font-semibold">{modeLabel(item.id)}</span>
                    <span className="mt-1 block text-[10px] text-white/35">
                      {item.credits} credits · {modeDescription(item.id)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <Field label="Daily description / idea">
              <textarea
                className="input min-h-[100px] resize-y"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="Example: Every day, advertise a different product from our shoe store..."
                maxLength={4000}
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Voice">
                <select
                  className="input"
                  value={voice}
                  onChange={(event) => setVoice(event.target.value)}
                >
                  <option value="sw-TZ-DaudiNeural">Daudi (male)</option>
                  <option value="sw-TZ-RehemaNeural">Rehema (female)</option>
                </select>
              </Field>
              <Field label="Post time (EAT)">
                <input
                  className="input"
                  type="time"
                  value={postTime}
                  onChange={(event) => setPostTime(event.target.value)}
                />
              </Field>
            </div>

            <UploadBox
              label="Master Avatar"
              hint="A photo of your spokesperson. It will be used every day."
              kind="avatar"
              accept="image/jpeg,image/png,image/webp"
              value={avatar}
              onChange={setAvatar}
              preview="image"
            />

            {needsScreen ? (
              <UploadBox
                label="Screen recording"
                hint="Record your app for 15–30 seconds."
                kind="screen"
                accept="video/mp4,video/quicktime,video/webm"
                value={screen}
                onChange={setScreen}
                preview="video"
              />
            ) : null}

            <div>
              <p className="label">Accounts to post to</p>
              {accounts.length === 0 ? (
                <p className="text-xs text-white/40">
                  You have no accounts. <Link href="/dashboard/social" className="text-mint-300">Connect one first →</Link>
                </p>
              ) : (
                <div className="space-y-2">
                  {accounts.map((account) => (
                    <label
                      key={account.id}
                      className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2.5"
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-mint-400"
                        checked={selectedAccounts.includes(account.id)}
                        onChange={() => toggleAccount(account.id)}
                      />
                      <span className="text-xs text-white/70">
                        {account.display_name || platformLabel(account.platform)}
                        <span className="ml-2 text-white/30">{platformLabel(account.platform)}</span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <Button
              className="w-full"
              loading={creating}
              onClick={() => void createSchedule()}
              disabled={!accounts.length}
            >
              Create schedule
            </Button>
            <p className="text-center text-[11px] leading-relaxed text-white/25">
              Each day uses the video credits plus 2 credits per post.
              The schedule pauses automatically when credits run low.
            </p>
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-semibold text-white">Your schedules</h3>
            <Button size="sm" variant="ghost" loading={loading} onClick={() => void load()}>
              Refresh
            </Button>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-3 py-12 text-sm text-white/45">
              <Spinner className="h-5 w-5" /> Loading...
            </div>
          ) : schedules.length === 0 ? (
            <EmptyState
              title="No schedules yet"
              description="Use the form on the left to create your first schedule. You can pause it at any time."
            />
          ) : (
            <div className="space-y-3">
              {schedules.map((schedule) => (
                <article key={schedule.id} className="card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="truncate text-sm font-semibold text-white">
                          {schedule.name || modeLabel(schedule.mode)}
                        </h4>
                        <span
                          className={`pill ${
                            schedule.active
                              ? 'border-mint-500/30 bg-mint-500/10 text-mint-200'
                              : 'border-white/10 bg-white/5 text-white/40'
                          }`}
                        >
                          {schedule.active ? 'Active' : 'Paused'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-white/35">
                        {modeLabel(schedule.mode)} · every day at {schedule.post_time} EAT ·{' '}
                        {schedule.target_account_ids.length} accounts
                      </p>
                      <p className="mt-1 text-[11px] text-white/30">
                        Next: {schedule.next_run_at ? formatDate(schedule.next_run_at) : '—'}
                      </p>
                      {schedule.last_error ? (
                        <p className="mt-2 rounded-lg bg-red-500/10 px-2 py-1.5 text-[11px] text-red-200">
                          {schedule.last_error}
                        </p>
                      ) : null}
                    </div>
                    <button
                      onClick={() => void toggle(schedule)}
                      className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                        schedule.active ? 'bg-mint-400' : 'bg-white/15'
                      }`}
                      aria-label="Enable or pause schedule"
                    >
                      <span
                        className={`absolute top-1 h-4 w-4 rounded-full bg-white transition ${
                          schedule.active ? 'left-6' : 'left-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => void runNow(schedule)}>
                      Run now
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!schedule.last_video_id}
                      onClick={() => void postLast(schedule)}
                    >
                      Post latest video
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto text-red-300/70 hover:bg-red-500/10"
                      onClick={() => void remove(schedule)}
                    >
                      Delete
                    </Button>
                  </div>
                  {schedule.last_video_id ? (
                    <Link
                      href="/dashboard/library"
                      className="mt-2 inline-block text-[11px] text-mint-300/80 hover:text-mint-200"
                    >
                      Latest video: {schedule.last_video_id.slice(0, 12)}… · {statusLabel('ready')} →
                    </Link>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
