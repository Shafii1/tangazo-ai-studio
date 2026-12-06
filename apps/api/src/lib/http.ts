import type { Context } from 'hono';
import type { ZodSchema } from 'zod';

export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code = 'APP_ERROR',
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export async function readJson(c: Context): Promise<unknown> {
  const text = await c.req.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new AppError(400, 'Invalid JSON', 'INVALID_JSON');
  }
}

export function parseWith<T>(schema: ZodSchema<T>, data: unknown): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError(
      400,
      issue?.message ?? 'Data si sahihi',
      'VALIDATION_ERROR',
      parsed.error.flatten(),
    );
  }
  return parsed.data;
}

export function assert(condition: unknown, message: string, status = 400): asserts condition {
  if (!condition) throw new AppError(status, message, 'ASSERTION_FAILED');
}
