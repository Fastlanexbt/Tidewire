/**
 * Which pages need a session, and where a visitor is sent. This is the OPTIMISTIC gate in middleware (it can read
 * the session cookie but not the database); the server layouts repeat the check against the database, which is
 * the authoritative one. Pure, so it is unit-tested.
 */

/** Pages that need a signed-in, email-verified user. */
const PROTECTED = [/^\/app(\/|$)/, /^\/home(\/|$)/, /^\/onboarding(\/|$)/, /^\/continue(\/|$)/];

/** Pages a signed-in, verified user has no reason to see. */
const GUEST_ONLY = [/^\/login(\/|$)/, /^\/register(\/|$)/, /^\/forgot-password(\/|$)/];

export interface GateInput {
  pathname: string;
  /** A Better Auth session cookie is present (it may still be expired or revoked; the server decides). */
  hasSessionCookie: boolean;
  /**
   * The signed cookie-cache copy of the session, when it is present and still fresh. `undefined` means "not
   * known" (expired cache), in which case the gate lets the request through and the server checks the database.
   */
  cachedEmailVerified?: boolean;
  /**
   * True outside production: the dev-only /app/_design component showcase needs no session. In production the page
   * itself also returns 404, so this flag is never the only guard.
   */
  devShowcase?: boolean;
}

const DESIGN_SHOWCASE = /^\/app\/_design\/?$/;

export type GateDecision = { action: 'next' } | { action: 'redirect'; location: string };

/** Only same-site relative paths survive: no open redirects through ?next=. */
export function safeNext(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\'))
    return null;
  return value;
}

export function gate({
  pathname,
  hasSessionCookie,
  cachedEmailVerified,
  devShowcase = false,
}: GateInput): GateDecision {
  if (devShowcase && DESIGN_SHOWCASE.test(pathname)) return { action: 'next' };
  if (PROTECTED.some((re) => re.test(pathname))) {
    if (!hasSessionCookie) {
      return { action: 'redirect', location: `/login?next=${encodeURIComponent(pathname)}` };
    }
    if (cachedEmailVerified === false) return { action: 'redirect', location: '/verify-email' };
    return { action: 'next' };
  }
  if (
    GUEST_ONLY.some((re) => re.test(pathname)) &&
    hasSessionCookie &&
    cachedEmailVerified === true
  ) {
    return { action: 'redirect', location: '/continue' };
  }
  return { action: 'next' };
}
