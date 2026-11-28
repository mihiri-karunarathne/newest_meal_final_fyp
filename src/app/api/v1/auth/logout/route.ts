import { NextResponse } from 'next/server';
import { clearSessionCookie, logoutCurrentSession } from '@/server/auth/session';
import { handleApiError } from '@/server/http';

export async function POST() {
  try {
    await logoutCurrentSession();
    await clearSessionCookie();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/auth/logout');
  }
}
