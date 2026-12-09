import { NextRequest, NextResponse } from 'next/server';

export function middleware(req: NextRequest) {
  const headers = new Headers(req.headers);
  const nextPath = `${req.nextUrl.pathname}${req.nextUrl.search}`;
  headers.set('x-dietdesk-next', nextPath);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
