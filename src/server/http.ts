import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { z, ZodError } from 'zod';
import { AppError } from '@/lib/errors';
import { logger } from './logger';

export function makeRequestId(): string {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

export function parseBody<T extends z.ZodTypeAny>(schema: T, raw: unknown): z.output<T> {
  try {
    return schema.parse(raw);
  } catch (err) {
    if (err instanceof ZodError) {
      const first = err.issues[0];
      const isOther =
        first?.code === 'custom' &&
        (first.params as Record<string, unknown> | undefined)?.appCode === 'OTHER_REQUIRED';
      if (isOther) {
        throw new AppError('OTHER_REQUIRED', first.message, 422, first.path.join('.'));
      }
      throw new AppError(
        'VALIDATION',
        first?.message || 'Please check the highlighted fields.',
        400,
        first?.path.join('.'),
      );
    }
    throw err;
  }
}

export function handleApiError(err: unknown, route: string): NextResponse {
  const requestId = makeRequestId();

  if (err instanceof AppError) {
    return NextResponse.json(
      {
        error: {
          code: err.code,
          message: err.message,
          field: err.field,
          details: err.details,
          requestId,
        },
      },
      { status: err.httpStatus },
    );
  }

  logger.error({ err, route, requestId }, 'Unhandled API error');
  return NextResponse.json(
    {
      error: {
        code: 'INTERNAL',
        message: `Something went wrong. Reference: ${requestId}. Try again; if it repeats, give this reference to the Hospital Administrator.`,
        requestId,
      },
    },
    { status: 500 },
  );
}
