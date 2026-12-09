import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { loginWithCredentials, setSessionCookie } from '@/server/auth/session';
import { recordAndCheckLoginIpRateLimit } from '@/server/auth/rate-limit';
import { handleApiError, parseBody } from '@/server/http';

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Enter your username'),
  password: z.string().min(1, 'Enter your password'),
});

export async function POST(req: NextRequest) {
  try {
    const ip =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
      req.headers.get('x-real-ip')?.trim() ??
      null;
    recordAndCheckLoginIpRateLimit(ip);

    const body = parseBody(loginSchema, await req.json());
    const ua = req.headers.get('user-agent') ?? null;

    const { user, token, expiresAt } = await loginWithCredentials(body.username, body.password, ip, ua);
    await setSessionCookie(token, expiresAt);

    return NextResponse.json({ user });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/auth/login');
  }
}
