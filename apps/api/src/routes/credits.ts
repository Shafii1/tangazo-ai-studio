import { Hono } from 'hono';
import { z } from 'zod';
import type { Bindings, Variables } from '../types';
import { requireAuth } from '../lib/auth';
import { getBalance, getLedger } from '../lib/credits';
import { AppError, parseWith, readJson } from '../lib/http';
import {
  CREDIT_PACKS,
  createCheckout,
  createSettloMobilePayment,
  listPayments,
  verifySettloCheckout,
} from '../lib/payments';

type AppEnv = { Bindings: Bindings; Variables: Variables };

export const creditRoutes = new Hono<AppEnv>();

creditRoutes.get('/packs', (c) => {
  return c.json({
    packs: CREDIT_PACKS,
    currency: c.env.PAYMENT_CURRENCY || 'TZS',
    mock: c.env.PAYMENTS_MOCK === 'true',
  });
});

creditRoutes.get('/', requireAuth, async (c) => {
  const user = c.get('user');
  const [balance, ledger, payments] = await Promise.all([
    getBalance(c.env, user.id),
    getLedger(c.env, user.id, 50),
    listPayments(c.env, user.id, 20),
  ]);
  return c.json({
    balance,
    packs: CREDIT_PACKS,
    ledger,
    payments,
    currency: c.env.PAYMENT_CURRENCY || 'TZS',
    autopilot_credits_per_post: Number.parseInt(c.env.AUTOPILOT_CREDITS_PER_POST || '2', 10),
  });
});

const checkoutSchema = z.object({
  pack_id: z.string().min(1),
  provider: z.enum(['settlo', 'flutterwave', 'selcom', 'mock']).optional(),
});

creditRoutes.post('/checkout', requireAuth, async (c) => {
  const user = c.get('user');
  const body = parseWith(checkoutSchema, await readJson(c));
  const provider =
    body.provider ??
    (c.env.PAYMENTS_MOCK === 'true'
      ? 'mock'
      : c.env.PAYMENT_PROVIDER === 'settlo' || c.env.SETTLO_SECRET_KEY
        ? 'settlo'
        : 'flutterwave');

  if (provider === 'mock' && c.env.PAYMENTS_MOCK !== 'true' && c.env.APP_ENV === 'production') {
    throw new AppError(403, 'Test payments are not allowed in production.', 'MOCK_DISABLED');
  }

  const result = await createCheckout(c.env, user, body.pack_id, provider).catch(
    (err: unknown) => {
      throw new AppError(
        502,
        err instanceof Error ? err.message : 'Failed to start payment.',
        'PAYMENT_ERROR',
      );
    },
  );
  return c.json(result, result.mode === 'mock' ? 201 : 200);
});

creditRoutes.get('/payments', requireAuth, async (c) => {
  return c.json({ payments: await listPayments(c.env, c.get('user').id, 50) });
});

creditRoutes.post('/verify', requireAuth, async (c) => {
  const body = parseWith(
    z.object({ reference: z.string().min(1).max(120) }),
    await readJson(c),
  );
  const result = await verifySettloCheckout(c.env, c.get('user').id, body.reference);
  return c.json(result);
});

creditRoutes.post('/mobile', requireAuth, async (c) => {
  const user = c.get('user');
  const body = parseWith(
    z.object({
      pack_id: z.string().min(1),
      phone: z.string().min(9).max(20),
    }),
    await readJson(c),
  );
  const result = await createSettloMobilePayment(c.env, user, getPackOrThrow(body.pack_id), body.phone).catch(
    (err: unknown) => {
      throw new AppError(
        502,
        err instanceof Error ? err.message : 'Failed to start mobile payment.',
        'PAYMENT_ERROR',
      );
    },
  );
  return c.json(result, 201);
});

function getPackOrThrow(packId: string) {
  const pack = CREDIT_PACKS.find((item) => item.id === packId);
  if (!pack) throw new AppError(400, 'Credit pack not found.', 'PACK_NOT_FOUND');
  return pack;
}
