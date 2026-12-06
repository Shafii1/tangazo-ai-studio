'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { api, ApiError, platformLabel } from '@/lib/api';
import type { SocialAccount, Video } from '@/lib/types';
import { Alert, Button, Modal, Spinner } from '@/components/ui';

export function PostModal({
  video,
  open,
  onClose,
  onDone,
}: {
  video: Video;
  open: boolean;
  onClose: () => void;
  onDone?: () => void;
}) {
  const { refresh } = useAuth();
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError('');
    setSuccess('');
    api<{ accounts: SocialAccount[] }>('/api/social/accounts')
      .then((data) => {
        setAccounts(data.accounts);
        setSelected(data.accounts.map((account) => account.id));
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Failed to load accounts.'))
      .finally(() => setLoading(false));
  }, [open]);

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }

  async function submit() {
    setPosting(true);
    setError('');
    setSuccess('');
    try {
      const result = await api<{ created: number; skipped: Array<{ accountId: string; reason: string }> }>(
        `/api/videos/${video.id}/post`,
        {
          method: 'POST',
          body: JSON.stringify({ account_ids: selected }),
        },
      );
      setSuccess(
        `${result.created} posts scheduled. They will go out within a few minutes. ${
          result.skipped.length ? `Skipped: ${result.skipped.length}.` : ''
        }`,
      );
      await refresh();
      onDone?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to post.');
    } finally {
      setPosting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Post video to social media"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={posting}>
            Close
          </Button>
          <Button
            onClick={() => void submit()}
            loading={posting}
            disabled={loading || selected.length === 0}
          >
            Post now ({selected.length})
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <Alert tone="error">{error}</Alert> : null}
        {success ? <Alert tone="success">{success}</Alert> : null}

        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <p className="text-sm font-medium text-white">{video.script?.title || 'Your video'}</p>
          <p className="mt-1 text-xs text-white/40">
            This uses 2 credits per account. The video may take a few minutes to appear.
          </p>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-white/45">
            <Spinner className="h-4 w-4" /> Loading accounts...
          </div>
        ) : accounts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 p-6 text-center">
            <p className="text-sm text-white/60">You have no connected accounts yet.</p>
            <Link
              href="/dashboard/social"
              className="mt-3 inline-block text-sm font-semibold text-mint-300 hover:text-mint-200"
            >
              Connect TikTok, Instagram or Facebook →
            </Link>
          </div>
        ) : (
          <div className="space-y-2">
            {accounts.map((account) => (
              <label
                key={account.id}
                className="flex cursor-pointer items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.02] px-4 py-3 transition hover:bg-white/[0.05]"
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-mint-400"
                  checked={selected.includes(account.id)}
                  onChange={() => toggle(account.id)}
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">
                    {account.display_name || platformLabel(account.platform)}
                  </p>
                  <p className="text-xs text-white/35">
                    {platformLabel(account.platform)} · {account.provider}
                  </p>
                </div>
              </label>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
