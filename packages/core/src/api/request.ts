import { randomBytes } from 'node:crypto';

/** Request helpers shared by every route handler. No Next imports: they work on the standard Headers. */

export const newRequestId = (): string => `req_${randomBytes(9).toString('hex')}`;

/**
 * The caller's IP for rate limiting. Behind a proxy the FIRST x-forwarded-for hop is the client; with no
 * proxy header all callers share the key "unknown" (so a missing header can never be used to dodge limits).
 */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || headers.get('x-real-ip')?.trim() || 'unknown';
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated mutations (SECURITY T9, on top of SameSite=Lax):
 *  - an Origin header, when present, must be this app's origin;
 *  - without Origin, a browser's Sec-Fetch-Site must say same-origin (or none, for a direct navigation);
 *  - with neither (curl, server-to-server) there is no browser to forge, so it is allowed.
 */
export function isAllowedOrigin(method: string, headers: Headers, appUrl: string): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return true;
  const appOrigin = new URL(appUrl).origin;
  const origin = headers.get('origin');
  if (origin !== null) return origin === appOrigin;
  const site = headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin' || site === 'none';
  return true;
}
