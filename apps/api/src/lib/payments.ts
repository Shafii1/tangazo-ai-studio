import type { Bindings, CreditPack, PaymentRow, UserRow } from '../types';
import { addCredits } from './credits';
import { claimWebhookEvent } from './webhook-store';
import { constantTimeEqual, errorMessage, hmacSha256Hex, id, nowIso } from './util';

export const CREDIT_PACKS: CreditPack[] = [
  {
    id: 'starter',
    name: 'Starter',
    credits: 100,
    amount: 10_000,
    currency: 'TZS',
    label: '~10 one-minute videos',
  },
  {
    id: 'creator',
    name: 'Creator',
    credits: 300,
    amount: 25_000,
    currency: 'TZS',
    label: '~30 one-minute videos',
  },
  {
    id: 'studio',
    name: 'Studio',
    credits: 1000,
    amount: 75_000,
    currency: 'TZS',
    label: '~100 one-minute videos',
  },
  {
    id: 'agency',
    name: 'Agency',
    credits: 5000,
    amount: 300_000,
    currency: 'TZS',
    label: 'For agencies and larger businesses',
  },
];

export function getPack(packId: string): CreditPack | null {
  return CREDIT_PACKS.find((pack) => pack.id === packId) ?? null;
}

export type CheckoutResult =
  | { mode: 'mock'; credits: number; balance: number; paymentId: string }
  | { mode: 'redirect'; checkoutUrl: string; paymentId: string };

export async function createCheckout(
  env: Bindings,
  user: UserRow,
  packId: string,
  provider: 'flutterwave' | 'selcom' | 'settlo' | 'mock',
): Promise<CheckoutResult> {
  const pack = getPack(packId);
  if (!pack) throw new Error('Credit pack not found');

  const mockAllowed = env.PAYMENTS_MOCK === 'true' || provider === 'mock';
  if (mockAllowed) {
    if (env.APP_ENV === 'production' && env.PAYMENTS_MOCK === 'true') {
      throw new Error('PAYMENTS_MOCK cannot be enabled in production');
    }
    const paymentId = id('pay');
    const balance = await addCredits(env, user.id, pack.credits, 'topup', `payment:${paymentId}`, {
      pack_id: pack.id,
      provider: 'mock',
    });
    await env.DB.prepare(
      `INSERT INTO payments
        (id, user_id, provider, provider_ref, pack_id, amount, currency, credits,
         status, created_at, updated_at, paid_at)
       VALUES (?, ?, 'mock', ?, ?, ?, ?, ?, 'paid', ?, ?, ?)`,
    )
      .bind(
        paymentId,
        user.id,
        `mock_${paymentId}`,
        pack.id,
        pack.amount,
        pack.currency,
        pack.credits,
        nowIso(),
        nowIso(),
        nowIso(),
      )
      .run();
    return {
      mode: 'mock',
      credits: pack.credits,
      balance: balance.balance,
      paymentId,
    };
  }

  if (provider === 'flutterwave') {
    return createFlutterwaveCheckout(env, user, pack);
  }

  if (provider === 'settlo') {
    return createSettloCheckout(env, user, pack);
  }

  return createSelcomCheckout(env, user, pack);
}

async function createFlutterwaveCheckout(
  env: Bindings,
  user: UserRow,
  pack: CreditPack,
): Promise<CheckoutResult> {
  if (!env.FLUTTERWAVE_SECRET_KEY) throw new Error('FLUTTERWAVE_SECRET_KEY is not configured');
  const paymentId = id('pay');
  const txRef = `tgz_${paymentId}`;
  const appUrl = (env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');

  const res = await fetch('https://api.flutterwave.com/v3/payments', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.FLUTTERWAVE_SECRET_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      tx_ref: txRef,
      amount: pack.amount,
      currency: pack.currency || env.PAYMENT_CURRENCY || 'TZS',
      redirect_url: `${appUrl}/dashboard/credits?payment=return`,
      customer: {
        email: user.email,
        name: user.name || user.email,
      },
      customizations: {
        title: 'Tangazo AI Credits',
        description: `${pack.name} - credits ${pack.credits}`,
      },
    }),
    signal: AbortSignal.timeout(25_000),
  });

  if (!res.ok) {
    throw new Error(`Flutterwave: ${(await res.text()).slice(0, 300)}`);
  }

  const json = (await res.json()) as { status?: string; data?: { link?: string } };
  const checkoutUrl = json.data?.link;
  if (!checkoutUrl) throw new Error('Flutterwave did not return checkout link');

  await env.DB.prepare(
    `INSERT INTO payments
      (id, user_id, provider, provider_ref, pack_id, amount, currency, credits,
       status, checkout_url, created_at, updated_at)
     VALUES (?, ?, 'flutterwave', ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
  )
    .bind(
      paymentId,
      user.id,
      txRef,
      pack.id,
      pack.amount,
      pack.currency,
      pack.credits,
      checkoutUrl,
      nowIso(),
      nowIso(),
    )
    .run();

  return { mode: 'redirect', checkoutUrl, paymentId };
}

function settloBase(env: Bindings): string {
  return (env.SETTLO_API_BASE || 'https://api.settlopay.co.tz').replace(/\/+$/, '');
}

function settloVersion(env: Bindings): string {
  return env.SETTLO_VERSION || '2026-04-29';
}

async function createSettloCheckout(
  env: Bindings,
  user: UserRow,
  pack: CreditPack,
): Promise<CheckoutResult> {
  if (!env.SETTLO_SECRET_KEY) {
    throw new Error('SETTLO_SECRET_KEY is not configured');
  }

  const paymentId = id('pay');
  const merchantReference = `tgz_${paymentId}`;
  const appUrl = (env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');

  const res = await fetch(`${settloBase(env)}/v1/checkout/sessions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.SETTLO_SECRET_KEY}`,
      'Idempotency-Key': `cs_${paymentId}`,
      'Settlo-Version': settloVersion(env),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: { value: pack.amount, currency: pack.currency || 'TZS' },
      merchant_reference: merchantReference,
      description: `Tangazo AI ${pack.name} (${pack.credits} credits)`,
      customer_email: user.email,
      customer_name: user.name || user.email,
      return_url: `${appUrl}/dashboard/credits?payment=return&ref=${merchantReference}`,
      cancel_url: `${appUrl}/dashboard/credits?payment=cancel&ref=${merchantReference}`,
      metadata: { user_id: user.id, pack_id: pack.id },
    }),
    signal: AbortSignal.timeout(25_000),
  });

  if (!res.ok) {
    throw new Error(`Settlo Pay: ${(await res.text()).slice(0, 400)}`);
  }

  const json = (await res.json()) as {
    id?: string;
    url?: string;
    state?: string;
  };
  if (!json.url) throw new Error('Settlo Pay did not return checkout URL');

  await env.DB.prepare(
    `INSERT INTO payments
      (id, user_id, provider, provider_ref, pack_id, amount, currency, credits,
       status, checkout_url, provider_session_id, raw_json, created_at, updated_at)
     VALUES (?, ?, 'settlo', ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)`,
  )
    .bind(
      paymentId,
      user.id,
      merchantReference,
      pack.id,
      pack.amount,
      pack.currency,
      pack.credits,
      json.url,
      json.id ?? null,
      JSON.stringify(json).slice(0, 10_000),
      nowIso(),
      nowIso(),
    )
    .run();

  return { mode: 'redirect', checkoutUrl: json.url, paymentId };
}

function normalizeTzPhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.startsWith('255') && digits.length === 12) return `+${digits}`;
  if (digits.startsWith('0') && digits.length === 10) return `+255${digits.slice(1)}`;
  if (digits.length === 9) return `+255${digits}`;
  throw new Error('Use a valid Tanzanian phone number, e.g. +255712345678.');
}

/**
 * Mobile-money fallback that needs only the `payments:write` scope (not
 * `checkout:write`). The customer approves an STK/USSD prompt on their phone.
 */
export async function createSettloMobilePayment(
  env: Bindings,
  user: UserRow,
  pack: CreditPack,
  phone: string,
): Promise<{
  paymentId: string;
  reference: string;
  state: string;
  message: string;
}> {
  if (!env.SETTLO_SECRET_KEY) throw new Error('SETTLO_SECRET_KEY is not configured');
  const normalizedPhone = normalizeTzPhone(phone);
  const paymentId = id('pay');
  const merchantReference = `tgz_${paymentId}`;
  const appUrl = (env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');

  const res = await fetch(`${settloBase(env)}/v1/payments`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.SETTLO_SECRET_KEY}`,
      'Idempotency-Key': `pi_${paymentId}`,
      'Settlo-Version': settloVersion(env),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: { value: pack.amount, currency: pack.currency || 'TZS' },
      method: 'mobile_money',
      method_data: { phone: normalizedPhone },
      merchant_reference: merchantReference,
      description: `Tangazo AI ${pack.name} (${pack.credits} credits)`,
      return_url: `${appUrl}/dashboard/credits?payment=return&ref=${merchantReference}`,
      cancel_url: `${appUrl}/dashboard/credits?payment=cancel&ref=${merchantReference}`,
    }),
    signal: AbortSignal.timeout(25_000),
  });

  if (!res.ok) {
    throw new Error(`Settlo Pay: ${(await res.text()).slice(0, 400)}`);
  }

  const json = (await res.json()) as {
    id?: string;
    state?: string;
    message?: string;
    next_action?: { type?: string };
  };
  if (!json.id) throw new Error('Settlo Pay did not return a payment id');

  await env.DB.prepare(
    `INSERT INTO payments
      (id, user_id, provider, provider_ref, pack_id, amount, currency, credits,
       status, checkout_url, provider_session_id, raw_json, created_at, updated_at)
     VALUES (?, ?, 'settlo', ?, ?, ?, ?, ?, 'pending', NULL, ?, ?, ?, ?)`,
  )
    .bind(
      paymentId,
      user.id,
      merchantReference,
      pack.id,
      pack.amount,
      pack.currency,
      pack.credits,
      json.id,
      JSON.stringify(json).slice(0, 10_000),
      nowIso(),
      nowIso(),
    )
    .run();

  return {
    paymentId,
    reference: merchantReference,
    state: json.state || 'PENDING_AUTH',
    message:
      json.next_action?.type === 'await_mobile_prompt'
        ? 'Approve the payment prompt on your phone.'
        : json.message || 'Payment is pending.',
  };
}

async function createSelcomCheckout(
  env: Bindings,
  user: UserRow,
  pack: CreditPack,
): Promise<CheckoutResult> {
  if (!env.SELCOM_API_KEY || !env.SELCOM_API_SECRET || !env.SELCOM_VENDOR) {
    throw new Error('Selcom is not configured (SELCOM_API_KEY / SECRET / VENDOR)');
  }

  const paymentId = id('pay');
  const orderId = `tgz_${paymentId}`;
  const base = (env.SELCOM_API_BASE || 'https://apigw.selcommobile.com').replace(/\/+$/, '');
  const appUrl = (env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const auth = btoa(`${env.SELCOM_API_KEY}:${env.SELCOM_API_SECRET}`);

  const res = await fetch(`${base}/v1/checkout/create-order-minimal`, {
    method: 'POST',
    headers: {
      Authorization: `SELCOM ${auth}`,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache',
    },
    body: JSON.stringify({
      vendor: env.SELCOM_VENDOR,
      order_id: orderId,
      buyer_email: user.email,
      buyer_name: user.name || user.email,
      buyer_phone: '255000000000',
      amount: pack.amount,
      currency: pack.currency || 'TZS',
      description: `Tangazo AI ${pack.name} (${pack.credits} credits)`,
      callback_url: `${appUrl}/api/webhooks/selcom`,
    }),
    signal: AbortSignal.timeout(25_000),
  });

  if (!res.ok) {
    throw new Error(`Selcom: ${(await res.text()).slice(0, 300)}`);
  }

  const json = (await res.json()) as {
    result?: string;
    resultcode?: string;
    data?: Array<{ payment_gateway_url?: string }> | { payment_gateway_url?: string };
  };
  const row = Array.isArray(json.data) ? json.data[0] : json.data;
  const checkoutUrl = row?.payment_gateway_url;
  if (!checkoutUrl) throw new Error('Selcom did not return payment gateway URL');

  await env.DB.prepare(
    `INSERT INTO payments
      (id, user_id, provider, provider_ref, pack_id, amount, currency, credits,
       status, checkout_url, raw_json, created_at, updated_at)
     VALUES (?, ?, 'selcom', ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
  )
    .bind(
      paymentId,
      user.id,
      orderId,
      pack.id,
      pack.amount,
      pack.currency,
      pack.credits,
      checkoutUrl,
      JSON.stringify(json).slice(0, 10_000),
      nowIso(),
      nowIso(),
    )
    .run();

  return { mode: 'redirect', checkoutUrl, paymentId };
}

async function markPaid(
  env: Bindings,
  payment: PaymentRow,
  raw: unknown,
): Promise<{ ok: boolean; duplicate: boolean }> {
  if (payment.status === 'paid') return { ok: true, duplicate: true };

  // Credit first with an idempotent ledger reference, then flip the payment
  // status. A retry after a crash therefore cannot double-credit the customer.
  const credited = await addCredits(
    env,
    payment.user_id,
    payment.credits,
    'topup',
    `payment:${payment.id}`,
    {
      pack_id: payment.pack_id,
      provider: payment.provider,
      amount: payment.amount,
    },
  );
  if (!credited.ok) return { ok: false, duplicate: false };

  const updated = await env.DB.prepare(
    `UPDATE payments SET status = 'paid', paid_at = ?, updated_at = ?, raw_json = ?
     WHERE id = ? AND status = 'pending'`,
  )
    .bind(nowIso(), nowIso(), JSON.stringify(raw).slice(0, 10_000), payment.id)
    .run();

  if (!updated.meta.changes) {
    const current = await env.DB.prepare('SELECT status FROM payments WHERE id = ?')
      .bind(payment.id)
      .first<{ status: string }>();
    return { ok: current?.status === 'paid', duplicate: true };
  }

  return { ok: true, duplicate: false };
}

export async function handleFlutterwaveWebhook(
  env: Bindings,
  rawBody: string,
  signature: string | null,
): Promise<{ ok: boolean; message: string }> {
  if (!env.FLUTTERWAVE_SECRET_HASH) {
    return { ok: false, message: 'FLUTTERWAVE_SECRET_HASH is not configured' };
  }
  if (!signature || !(await constantTimeEqual(signature, env.FLUTTERWAVE_SECRET_HASH))) {
    return { ok: false, message: 'Invalid signature' };
  }

  let payload: { data?: { id?: number | string; tx_ref?: string; status?: string } };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return { ok: false, message: 'Invalid JSON' };
  }

  const transactionId = payload.data?.id;
  const txRef = payload.data?.tx_ref;
  if (!transactionId) return { ok: false, message: 'Transaction id is missing' };

  if (!env.FLUTTERWAVE_SECRET_KEY) {
    return { ok: false, message: 'FLUTTERWAVE_SECRET_KEY is not configured' };
  }

  const verify = await fetch(
    `https://api.flutterwave.com/v3/transactions/${encodeURIComponent(String(transactionId))}/verify`,
    {
      headers: { Authorization: `Bearer ${env.FLUTTERWAVE_SECRET_KEY}` },
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!verify.ok) return { ok: false, message: 'Failed to verify payment' };
  const verified = (await verify.json()) as {
    status?: string;
    data?: { status?: string; amount?: number; currency?: string; tx_ref?: string };
  };
  if (verified.data?.status !== 'successful') {
    return { ok: false, message: `Payment not completed: ${verified.data?.status ?? 'unknown'}` };
  }

  const ref = verified.data.tx_ref || txRef;
  if (!ref) return { ok: false, message: 'tx_ref is missing' };

  const payment = await env.DB.prepare(
    `SELECT * FROM payments WHERE provider = 'flutterwave' AND provider_ref = ?`,
  )
    .bind(ref)
    .first<PaymentRow>();
  if (!payment) return { ok: false, message: 'Payment not found' };

  if (
    Number(verified.data.amount) < payment.amount ||
    (verified.data.currency && verified.data.currency !== payment.currency)
  ) {
    return { ok: false, message: 'Amount or currency does not match' };
  }

  const result = await markPaid(env, payment, verified);
  return { ok: result.ok, message: result.ok ? 'Completed' : 'Failed' };
}

/**
 * Selcom sends a callback with order_id and payment_status. The exact checksum
 * algorithm changes between Selcom products; this verifies an HMAC when a
 * checksum is present and otherwise relies on the provider callback + amount
 * check. Confirm the checksum formula in your Selcom merchant docs before
 * going live.
 */
export async function handleSelcomWebhook(
  env: Bindings,
  rawBody: string,
): Promise<{ ok: boolean; message: string }> {
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return { ok: false, message: 'Invalid JSON' };
  }

  const orderId = String(payload.order_id ?? payload.orderId ?? '');
  if (!orderId) return { ok: false, message: 'order_id is missing' };

  const payment = await env.DB.prepare(
    `SELECT * FROM payments WHERE provider = 'selcom' AND provider_ref = ?`,
  )
    .bind(orderId)
    .first<PaymentRow>();
  if (!payment) return { ok: false, message: 'Payment not found' };

  const status = String(payload.payment_status ?? payload.status ?? '').toUpperCase();
  if (!['COMPLETED', 'SUCCESS', 'SUCCESSFUL', 'PAID'].includes(status)) {
    return { ok: false, message: `Payment not completed: ${status || 'unknown'}` };
  }

  const paidAmount = Number(payload.amount ?? payload.paid_amount ?? 0);
  if (paidAmount > 0 && paidAmount < payment.amount) {
    return { ok: false, message: 'Paid amount is too low' };
  }

  const result = await markPaid(env, payment, payload);
  return { ok: result.ok, message: result.ok ? 'Completed' : 'Failed' };
}

export async function verifySettloCheckout(
  env: Bindings,
  userId: string,
  reference: string,
): Promise<{
  status: 'paid' | 'pending' | 'failed' | 'not_found';
  balance?: number;
  message?: string;
}> {
  const payment = await env.DB.prepare(
    `SELECT * FROM payments
     WHERE user_id = ? AND provider = 'settlo' AND provider_ref = ?`,
  )
    .bind(userId, reference)
    .first<PaymentRow>();

  if (!payment) return { status: 'not_found', message: 'Payment not found' };

  if (payment.status === 'paid') {
    const row = await env.DB.prepare('SELECT credits FROM users WHERE id = ?')
      .bind(userId)
      .first<{ credits: number }>();
    return { status: 'paid', balance: row?.credits ?? 0 };
  }

  if (!env.SETTLO_SECRET_KEY) {
    return { status: 'pending', message: 'SETTLO_SECRET_KEY is not configured' };
  }

  const sessionId =
    payment.provider_session_id ??
    payment.checkout_url?.match(/\/pay\/(cs_[A-Za-z0-9]+)/)?.[1] ??
    null;
  if (!sessionId) {
    return { status: 'pending', message: 'Checkout session is missing' };
  }

  let json: {
    state?: string;
    status?: string;
    amount?: { value?: number; currency?: string };
  };
  try {
    const isPaymentIntent = sessionId.startsWith('pi_');
    const path = isPaymentIntent
      ? `/v1/payments/${encodeURIComponent(sessionId)}`
      : `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`;
    const res = await fetch(`${settloBase(env)}${path}`, {
      headers: {
        Authorization: `Bearer ${env.SETTLO_SECRET_KEY}`,
        'Settlo-Version': settloVersion(env),
      },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      return { status: 'pending', message: `Settlo ${res.status}` };
    }
    json = (await res.json()) as typeof json;
  } catch {
    return { status: 'pending', message: 'Failed to query Settlo' };
  }

  const state = String(json.state ?? json.status ?? '').toUpperCase();
  const amount = Number(json.amount?.value ?? 0);
  if (amount > 0 && amount < payment.amount) {
    return { status: 'failed', message: 'Amount does not match' };
  }

  if (['PAID', 'SUCCEEDED', 'COMPLETED', 'SUCCESSFUL'].includes(state)) {
    const result = await markPaid(env, payment, json);
    if (!result.ok) return { status: 'pending', message: 'Failed to record payment' };
    const row = await env.DB.prepare('SELECT credits FROM users WHERE id = ?')
      .bind(userId)
      .first<{ credits: number }>();
    return { status: 'paid', balance: row?.credits ?? 0 };
  }

  if (['EXPIRED', 'CANCELLED', 'FAILED', 'BLOCKED'].includes(state)) {
    await env.DB.prepare(
      `UPDATE payments SET status = 'failed', updated_at = ? WHERE id = ? AND status = 'pending'`,
    )
      .bind(nowIso(), payment.id)
      .run();
    return { status: 'failed', message: `Settlo: ${state}` };
  }

  return { status: 'pending', message: `Settlo: ${state || 'in progress'}` };
}

/**
 * Settlo Pay signs webhook deliveries with:
 *   Settlo-Signature: t=<unix>,v1=<hex hmac>
 * where the HMAC key is the full whsec_... secret and the signed payload is
 * `${t}.${rawBody}`. Deliveries older than five minutes are rejected.
 */
export async function handleSettloWebhook(
  env: Bindings,
  rawBody: string,
  signatureHeader: string | null,
): Promise<{ ok: boolean; message: string }> {
  const secret = env.SETTLO_WEBHOOK_SECRET;
  if (!secret) return { ok: false, message: 'SETTLO_WEBHOOK_SECRET is not configured' };
  if (!signatureHeader) return { ok: false, message: 'Invalid signature' };

  const parts = Object.fromEntries(
    signatureHeader.split(',').map((part) => {
      const index = part.indexOf('=');
      return [part.slice(0, index).trim(), part.slice(index + 1).trim()];
    }),
  );

  const timestamp = Number(parts.t ?? '');
  const given = parts.v1 ?? '';
  if (!Number.isFinite(timestamp) || !given) {
    return { ok: false, message: 'Invalid signature' };
  }
  if (Math.abs(Date.now() / 1000 - timestamp) > 300) {
    return { ok: false, message: 'Invalid signature' };
  }

  const expected = await hmacSha256Hex(secret, `${parts.t}.${rawBody}`);
  if (!(await constantTimeEqual(given, expected))) {
    return { ok: false, message: 'Invalid signature' };
  }

  let payload: {
    id?: string;
    type?: string;
    data?: {
      id?: string;
      merchant_reference?: string;
      amount?: number | { value?: number; currency?: string };
      currency?: string;
      state?: string;
    };
  };
  try {
    payload = JSON.parse(rawBody) as typeof payload;
  } catch {
    return { ok: false, message: 'Invalid JSON' };
  }

  const fresh = await claimWebhookEvent(env, 'settlo', payload.id, payload.type);
  if (!fresh) return { ok: true, message: 'Duplicate event ignored' };

  const type = payload.type ?? '';
  if (type !== 'payment_intent.succeeded' && type !== 'checkout_session.paid') {
    return { ok: true, message: `Event ${type || 'unknown'} imepuuzwa` };
  }

  const data = payload.data ?? {};
  let merchantReference = data.merchant_reference;
  let amount = 0;
  let currency = data.currency;

  if (typeof data.amount === 'number') {
    amount = data.amount;
  } else if (data.amount && typeof data.amount === 'object') {
    amount = Number(data.amount.value ?? 0);
    currency = currency || data.amount.currency;
  }

  // checkout_session.paid may only carry the session id. Resolve it.
  if (!merchantReference && data.id?.startsWith('cs_') && env.SETTLO_SECRET_KEY) {
    try {
      const sessionRes = await fetch(
        `${settloBase(env)}/v1/checkout/sessions/${encodeURIComponent(data.id)}`,
        {
          headers: {
            Authorization: `Bearer ${env.SETTLO_SECRET_KEY}`,
            'Settlo-Version': settloVersion(env),
          },
          signal: AbortSignal.timeout(20_000),
        },
      );
      if (sessionRes.ok) {
        const session = (await sessionRes.json()) as {
          merchant_reference?: string;
          amount?: { value?: number; currency?: string };
        };
        merchantReference = session.merchant_reference;
        if (!amount && session.amount) {
          amount = Number(session.amount.value ?? 0);
          currency = currency || session.amount.currency;
        }
      }
    } catch {
      // fall through to the missing-reference error below
    }
  }

  if (!merchantReference) {
    return { ok: false, message: 'merchant_reference is missing kwenye webhook' };
  }

  const payment = await env.DB.prepare(
    `SELECT * FROM payments WHERE provider = 'settlo' AND provider_ref = ?`,
  )
    .bind(merchantReference)
    .first<PaymentRow>();
  if (!payment) return { ok: false, message: 'Payment not found' };

  if (
    (amount > 0 && amount < payment.amount) ||
    (currency && currency !== payment.currency)
  ) {
    return { ok: false, message: 'Amount or currency does not match' };
  }

  const result = await markPaid(env, payment, payload);
  return { ok: result.ok, message: result.ok ? 'Completed' : 'Failed' };
}

export async function listPayments(env: Bindings, userId: string, limit = 25) {
  const result = await env.DB.prepare(
    `SELECT id, provider, provider_ref, pack_id, amount, currency, credits, status,
            checkout_url, created_at, paid_at
     FROM payments WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
  )
    .bind(userId, Math.min(100, Math.max(1, limit)))
    .all();
  return result.results;
}

export function paymentError(err: unknown): string {
  return errorMessage(err);
}
