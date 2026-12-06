'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, EmptyState, Spinner } from '@/components/ui';
import { api, ApiError, platformLabel } from '@/lib/api';
import type { ProviderInfo, SocialAccount } from '@/lib/types';

const PLATFORMS = [
  { id: 'tiktok', label: 'TikTok', tone: 'from-white/15 to-white/5', mark: 'TT' },
  { id: 'instagram', label: 'Instagram', tone: 'from-pink-500/25 to-sun-400/15', mark: 'IG' },
  { id: 'facebook', label: 'Facebook', tone: 'from-blue-500/25 to-blue-400/10', mark: 'FB' },
];

export default function SocialPage() {
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [provider, setProvider] = useState<ProviderInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [connecting, setConnecting] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pollRef = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const [accountsData, providerData] = await Promise.all([
        api<{ accounts: SocialAccount[] }>('/api/social/accounts'),
        api<ProviderInfo>('/api/social/providers'),
      ]);
      setAccounts(accountsData.accounts);
      setProvider(providerData);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load social accounts.');
    } finally {
      setLoading(false);
    }
  }, []);

  const sync = useCallback(async (quiet = false) => {
    if (!quiet) setSyncing(true);
    setError('');
    try {
      const data = await api<{ accounts: SocialAccount[]; synced: number }>('/api/social/sync', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setAccounts(data.accounts);
      if (data.synced > 0) {
        setNotice(`${data.synced} accounts connected.`);
        window.setTimeout(() => setNotice(''), 5000);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to sync accounts.');
    } finally {
      if (!quiet) setSyncing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    if (window.location.search.includes('connected=')) {
      void sync(true);
      startPolling();
    }
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [load, sync]);

  function startPolling() {
    if (pollRef.current) window.clearInterval(pollRef.current);
    let attempts = 0;
    pollRef.current = window.setInterval(() => {
      attempts += 1;
      void sync(true);
      if (attempts >= 30 && pollRef.current) {
        window.clearInterval(pollRef.current);
        pollRef.current = null;
      }
    }, 4000);
  }

  async function connect(platform: string) {
    setError('');
    setNotice('');
    setConnecting(platform);
    try {
      const data = await api<{ url: string; provider: string }>('/api/social/connect', {
        method: 'POST',
        body: JSON.stringify({ platform }),
      });
      const popup = window.open(data.url, 'tangazo-social', 'width=620,height=780');
      if (!popup) {
        setError('The browser blocked the popup. Allow popups for this site and try again.');
      } else {
        setNotice('Complete authorization in the new window. We will sync your account automatically.');
        startPolling();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to start OAuth.');
    } finally {
      setConnecting('');
    }
  }

  async function disconnect(account: SocialAccount) {
    if (!window.confirm(`Disconnect ${account.display_name || platformLabel(account.platform)}?`)) {
      return;
    }
    try {
      await api(`/api/social/accounts/${account.id}`, { method: 'DELETE' });
      setAccounts((current) => current.filter((item) => item.id !== account.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to disconnect the account.');
    }
  }

  const configured = provider ? provider.configured[provider.provider] : true;

  return (
    <div className="space-y-7">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mint-300">
            Social
          </p>
          <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-white">
            Connect your accounts
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-white/45">
            Use OAuth to post to TikTok, Instagram Reels and Facebook Page. You
            never share your password with Tangazo AI.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" loading={syncing} onClick={() => void sync()}>
            Sync accounts
          </Button>
        </div>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {!configured ? (
        <Alert tone="info">
          Social provider is not configured on the server. Set{' '}
          <code className="rounded bg-black/30 px-1.5 py-0.5 text-xs">
            {provider?.provider === 'bundle' ? 'BUNDLE_API_KEY' : 'POSTPEER_API_KEY'}
          </code>{' '}
          to connect accounts.
        </Alert>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        {PLATFORMS.map((platform) => (
          <div key={platform.id} className="card card-hover overflow-hidden">
            <div className={`flex h-28 items-center justify-center bg-gradient-to-br ${platform.tone}`}>
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-white/15 bg-ink-900/60 font-display text-lg font-bold text-white">
                {platform.mark}
              </span>
            </div>
            <div className="p-5">
              <h3 className="text-sm font-semibold text-white">{platform.label}</h3>
              <p className="mt-1 text-xs text-white/40">
                {platform.id === 'instagram'
                  ? 'Reels and feed posts'
                  : platform.id === 'facebook'
                    ? 'Facebook Page videos'
                    : 'TikTok videos'}
              </p>
              <Button
                className="mt-4 w-full"
                size="sm"
                loading={connecting === platform.id}
                onClick={() => void connect(platform.id)}
              >
                Connect
              </Button>
            </div>
          </div>
        ))}
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold text-white">Connected accounts</h3>
          <span className="text-xs text-white/35">
            {provider?.provider === 'bundle' ? 'Bundle.social' : 'PostPeer'}
          </span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-3 py-12 text-sm text-white/45">
            <Spinner className="h-5 w-5" /> Loading...
          </div>
        ) : accounts.length === 0 ? (
          <EmptyState
            title="No accounts yet"
            description="Click “Connect” above, complete OAuth, then come back here. We will sync your account automatically."
          />
        ) : (
          <div className="space-y-2">
            {accounts.map((account) => (
              <div
                key={account.id}
                className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.02] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-mint-400/10 text-xs font-bold text-mint-200">
                    {platformLabel(account.platform).slice(0, 2).toUpperCase()}
                  </span>
                  <div>
                    <p className="text-sm font-medium text-white">
                      {account.display_name || platformLabel(account.platform)}
                    </p>
                    <p className="text-xs text-white/35">
                      {platformLabel(account.platform)} · {account.provider} · {account.status}
                    </p>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-300/70 hover:bg-red-500/10 hover:text-red-200"
                  onClick={() => void disconnect(account)}
                >
                  Disconnect
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="card border-white/10 p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/45">
          How OAuth works
        </p>
        <p className="mt-2 text-sm leading-relaxed text-white/45">
          We redirect you to the official {provider?.provider === 'bundle' ? 'Bundle.social' : 'PostPeer'} page.
          There you choose the account you want. Tangazo AI never sees your password;
          we only get permission to post. You can disconnect at any time.
        </p>
      </div>
    </div>
  );
}
