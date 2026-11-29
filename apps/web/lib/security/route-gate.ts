/**
 * Which pages need a session, and where a visitor is sent. This is the OPTIMISTIC gate in middleware (it can read
 * the session cookie but not the database); the server layouts repeat the check against the database, which is
 * the authoritative one. Pure, so it is unit-tested.
 */

/** Pages that need a signed-in, email-verified user. */
const PROTECTED = [
  /^\/app(\/|$)/,
  /^\/home(\/|$)/,
  /^\/send(\/|$)/,
  /^\/receive(\/|$)/,
  /^\/swap(\/|$)/,
  /^\/onboarding(\/|$)/,
  /^\/start(\/|$)/,
  /^\/continue(\/|$)/,
];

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
  /** The `?next=` value of the request, carried through the redirect of a signed-in visitor off /login. */
  next?: string | null;
}

const DESIGN_SHOWCASE = /^\/app\/_design\/?$/;

export type GateDecision = { action: 'next' } | { action: 'redirect'; location: string };

/** Only same-site relative paths survive: no open redirects through ?next=. */
export function safeNext(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\'))
    return null;
  // Browsers drop tabs and line breaks inside a URL, so "/\t/host" would become "//host".
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  return value;
}

export function gate({
  pathname,
  hasSessionCookie,
  cachedEmailVerified,
  devShowcase = false,
  next,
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
    // /continue picks the person's home (or the wallet step) on the server; the safe ?next= rides along.
    const safe = safeNext(next);
    return {
      action: 'redirect',
      location: safe ? `/continue?next=${encodeURIComponent(safe)}` : '/continue',
    };
  }
  return { action: 'next' };
}
