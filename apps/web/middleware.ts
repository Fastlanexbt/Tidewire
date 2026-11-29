import { getCookieCache, getSessionCookie } from 'better-auth/cookies';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { gate } from '@/lib/security/route-gate';
import { newNonce, securityHeaders } from '@/lib/security/headers';

/**
 * Edge middleware: security headers on every response, and the optimistic route gate (protect /app, /home and
 * /onboarding; send unverified users to /verify-email). It never touches the database: the server layouts do
 * the authoritative session check. NEXT_PUBLIC_* values are inlined at build time, so reading them is safe here.
 */

const isProd = process.env.NODE_ENV === 'production';
const isDev = process.env.NODE_ENV === 'development';
const chainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 31337);

export async function middleware(req: NextRequest) {
  const nonce = newNonce();
  const headers = securityHeaders({ nonce, isDev, isProd, chainId });

  const hasSessionCookie = getSessionCookie(req) !== null;
  let cachedEmailVerified: boolean | undefined;
  if (hasSessionCookie) {
    const cached = await getCookieCache(req, { secret: process.env.BETTER_AUTH_SECRET }).catch(
      () => null,
    );
    cachedEmailVerified = cached?.user.emailVerified;
  }

  const decision = gate({
    pathname: req.nextUrl.pathname,
    hasSessionCookie,
    cachedEmailVerified,
    devShowcase: !isProd,
    next: req.nextUrl.searchParams.get('next'),
  });
  const response =
    decision.action === 'redirect'
      ? NextResponse.redirect(new URL(decision.location, req.url))
      : (() => {
          // Next reads the nonce from the CSP on the REQUEST to stamp its own scripts.
          const forward = new Headers(req.headers);
          forward.set('x-nonce', nonce);
          forward.set('Content-Security-Policy', headers['Content-Security-Policy'] as string);
          return NextResponse.next({ request: { headers: forward } });
        })();

  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
}

export const config = {
  // Everything except static assets. API routes get the headers too (their JSON is not a document, but a stray
  // HTML error page would be).
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
