'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { Alert, Button, Field, Spinner } from '@/components/ui';
import { api, ApiError, formatDate, formatTZS, timeAgo } from '@/lib/api';
import type { CreditPack, LedgerEntry, Payment } from '@/lib/types';

type CreditData = {
  balance: number;
  packs: CreditPack[];
  ledger: LedgerEntry[];
  payments: Payment[];
  currency: string;
  autopilot_credits_per_post: number;
};

export default function CreditsPage() {
  const { refresh } = useAuth();
  const [data, setData] = useState<CreditData | null>(null);
  const [loading, setLoading] = useState(true);
  const [buying, setBuying] = useState('');
  const [mobilePaying, setMobilePaying] = useState('');
  const [phone, setPhone] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api<CreditData>('/api/credits');
      setData(result);
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load credits.');
    } finally {
      setLoading(false);
    }
  }, [refresh]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get('ref');
    const payment = params.get('payment');
    if (!reference || !payment) return;

    if (payment === 'cancel') {
      setNotice('Payment cancelled. No credits were added.');
      return;
    }
    if (payment !== 'return') return;

    let stopped = false;
    let attempts = 0;
    let timer: number | undefined;
    setVerifying(true);

    const check = async () => {
      attempts += 1;
      try {
        const result = await api<{
          status: 'paid' | 'pending' | 'failed' | 'not_found';
          balance?: number;
          message?: string;
        }>('/api/credits/verify', {
          method: 'POST',
          body: JSON.stringify({ reference }),
        });

        if (stopped) return;
        if (result.status === 'paid') {
          stopped = true;
          if (timer) window.clearInterval(timer);
          setVerifying(false);
          setNotice(`Payment completed. Your balance is ${result.balance ?? 0} credits.`);
          await load();
        } else if (result.status === 'failed' || result.status === 'not_found') {
          stopped = true;
          if (timer) window.clearInterval(timer);
          setVerifying(false);
          setError(result.message || 'The payment was not completed.');
        } else if (attempts >= 18) {
          stopped = true;
          if (timer) window.clearInterval(timer);
          setVerifying(false);
          setNotice('Payment is still awaiting confirmation. Click “Refresh” after a minute.');
        }
      } catch {
        if (attempts >= 18) {
          stopped = true;
          if (timer) window.clearInterval(timer);
          setVerifying(false);
        }
      }
    };

    void check();
    timer = window.setInterval(check, 5000);
    return () => {
      stopped = true;
      if (timer) window.clearInterval(timer);
    };
  }, [load]);

  async function payMobile(pack: CreditPack) {
    if (!phone.trim()) {
      setError('Enter your mobile money number first.');
      return;
    }
    setMobilePaying(pack.id);
    setError('');
    setNotice('');
    try {
      const result = await api<{
        paymentId: string;
        reference: string;
        state: string;
        message: string;
      }>('/api/credits/mobile', {
        method: 'POST',
        body: JSON.stringify({ pack_id: pack.id, phone: phone.trim() }),
      });
      window.location.href = `/dashboard/credits?payment=return&ref=${encodeURIComponent(
        result.reference,
      )}`;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to start mobile payment.');
    } finally {
      setMobilePaying('');
    }
  }

  async function buy(pack: CreditPack) {
    setBuying(pack.id);
    setError('');
    setNotice('');
    try {
      const result = await api<{
        mode: 'mock' | 'redirect';
        credits?: number;
        balance?: number;
        checkout_url?: string;
      }>('/api/credits/checkout', {
        method: 'POST',
        body: JSON.stringify({ pack_id: pack.id }),
      });

      if (result.mode === 'redirect' && result.checkout_url) {
        window.location.href = result.checkout_url;
        return;
      }

      setNotice(`${result.credits ?? pack.credits} credits added. Balance: ${result.balance ?? '—'}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to start the payment.');
    } finally {
      setBuying('');
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center gap-3 text-sm text-white/45">
        <Spinner className="h-5 w-5" /> Loading credits...
      </div>
    );
  }

  return (
    <div className="space-y-7">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mint-300">
          Credits
        </p>
        <h2 className="mt-2 font-display text-3xl font-semibold tracking-tight text-white">
          Buy credits
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-white/45">
          No subscription. Credits stay in your account and are used when you
          create or post videos.
        </p>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {verifying ? (
        <Alert tone="info">
          We are verifying your payment with Settlo Pay... this may take a few seconds.
        </Alert>
      ) : null}

      <div className="card border-mint-400/20 bg-mint-400/[0.04] p-5">
        <div className="grid gap-4 md:grid-cols-[1.1fr_1fr] md:items-end">
          <Field
            label="Mobile money number"
            hint="M-Pesa, Mixx by Yas, Airtel Money or HaloPesa. You will approve a prompt on your phone."
          >
            <input
              className="input"
              type="tel"
              inputMode="tel"
              placeholder="+255 712 345 678"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
            />
          </Field>
          <p className="text-xs leading-relaxed text-white/40">
            Enter your number, choose a pack below, then press <span className="text-white/70">Pay with mobile money</span>.
            The credits are added after Settlo Pay confirms the payment.
          </p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-[1.2fr_2fr]">
        <div className="card border-mint-400/20 bg-gradient-to-br from-mint-400/10 to-ink-800 p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-mint-200/80">
            Current balance
          </p>
          <p className="mt-3 font-display text-5xl font-semibold text-white">
            {data?.balance.toLocaleString() ?? 0}
          </p>
          <p className="mt-1 text-sm text-white/45">credits</p>
          <div className="mt-5 space-y-2 border-t border-white/10 pt-4 text-xs text-white/45">
            <div className="flex justify-between">
              <span>≈ 1-minute videos</span>
              <span className="text-white/75">{Math.floor((data?.balance ?? 0) / 10)}</span>
            </div>
            <div className="flex justify-between">
              <span>≈ App demo</span>
              <span className="text-white/75">{Math.floor((data?.balance ?? 0) / 12)}</span>
            </div>
            <div className="flex justify-between">
              <span>≈ 5-minute stories</span>
              <span className="text-white/75">{Math.floor((data?.balance ?? 0) / 60)}</span>
            </div>
            <div className="flex justify-between">
              <span>Post to social</span>
              <span className="text-white/75">{data?.autopilot_credits_per_post ?? 2} per post</span>
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {data?.packs.map((pack) => (
            <div
              key={pack.id}
              className={`card flex flex-col p-5 ${
                pack.id === 'creator' ? 'border-mint-400/30 bg-mint-400/[0.05]' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-white">{pack.name}</p>
                  <p className="mt-1 text-xs text-white/35">{pack.label}</p>
                </div>
                {pack.id === 'creator' ? (
                  <span className="pill border-sun-400/30 bg-sun-400/10 text-sun-200">Popular</span>
                ) : null}
              </div>
              <p className="mt-4 font-display text-2xl font-semibold text-white">
                {pack.credits.toLocaleString()}
                <span className="ml-1 text-xs font-normal text-white/35">credits</span>
              </p>
              <p className="text-sm text-white/45">{formatTZS(pack.amount)}</p>
              <Button
                className="mt-4 w-full"
                size="sm"
                loading={mobilePaying === pack.id}
                onClick={() => void payMobile(pack)}
              >
                Pay with mobile money
              </Button>
              <Button
                className="mt-2 w-full"
                size="sm"
                variant="secondary"
                loading={buying === pack.id}
                onClick={() => void buy(pack)}
              >
                Card / checkout
              </Button>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h3 className="text-sm font-semibold text-white">Credit history</h3>
          {data?.ledger.length ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-white/30">
                  <tr>
                    <th className="pb-2 font-medium">Time</th>
                    <th className="pb-2 font-medium">Type</th>
                    <th className="pb-2 text-right font-medium">Change</th>
                    <th className="pb-2 text-right font-medium">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {data.ledger.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2 text-white/40">{timeAgo(entry.created_at)}</td>
                      <td className="py-2 text-white/65">{entry.kind}</td>
                      <td
                        className={`py-2 text-right font-medium ${
                          entry.delta > 0 ? 'text-mint-300' : 'text-white/50'
                        }`}
                      >
                        {entry.delta > 0 ? '+' : ''}
                        {entry.delta}
                      </td>
                      <td className="py-2 text-right text-white/45">{entry.balance_after}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 text-xs text-white/40">No transactions yet.</p>
          )}
        </section>

        <section className="card p-5">
          <h3 className="text-sm font-semibold text-white">Payments</h3>
          {data?.payments.length ? (
            <div className="mt-4 space-y-3">
              {data.payments.map((payment) => (
                <div
                  key={payment.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2.5"
                >
                  <div>
                    <p className="text-xs font-medium text-white/75">
                      {payment.pack_id} · {payment.credits} credits
                    </p>
                    <p className="text-[11px] text-white/30">
                      {formatDate(payment.created_at)} · {payment.provider}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-white/60">{formatTZS(payment.amount)}</p>
                    <p
                      className={`text-[11px] ${
                        payment.status === 'paid' ? 'text-mint-300' : 'text-sun-300'
                      }`}
                    >
                      {payment.status}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 text-xs text-white/40">No payments yet.</p>
          )}
          <p className="mt-4 text-[11px] leading-relaxed text-white/25">
            We use Settlo Pay. For M-Pesa, Mixx by Yas, Airtel Money, HaloPesa
            or card, you will be redirected to a secure payment page.
          </p>
        </section>
      </div>
    </div>
  );
}
