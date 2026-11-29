import { safeNext } from '@/lib/security/route-gate';

/**
 * Where a signed-in person belongs. One place decides it, so no screen hard-codes "/app" or "/home" after signing
 * in (ACCOUNT_TYPES.md §2). Pure (no React, no server imports): the server pages, the sign-in forms and the tests
 * all use it.
 *
 * - Individual accounts: the Individual home.
 * - Business and Global accounts: the Business overview.
 */
export type AccountTypeName = 'INDIVIDUAL' | 'BUSINESS' | 'GLOBAL';

export const INDIVIDUAL_HOME = '/home';
export const BUSINESS_HOME = '/app';
/** The wallet step of sign-up. A person who has not finished it is sent here instead of home. */
export const ONBOARDING_PATH = '/onboarding';
/** The page that decides where a signed-in person goes next (see app/continue/page.tsx). */
export const CONTINUE_PATH = '/continue';

export function getHomePath(user: { accountType: AccountTypeName }): string {
  return user.accountType === 'INDIVIDUAL' ? INDIVIDUAL_HOME : BUSINESS_HOME;
}

const under = (path: string, base: string) => new RegExp(`^${base}(?:[/?#]|$)`).test(path);

/** Pages that must never be a sign-in destination (it would bounce straight back). */
const AUTH_PAGES = ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email'];

/** The pages that belong to an Individual account only (/app/history is theirs too, but lives under /app). */
export const INDIVIDUAL_PAGES = [INDIVIDUAL_HOME, '/send', '/receive', '/swap'] as const;

/**
 * May this account type land on `path`? An Individual never sees the Business pages under /app (the one exception is
 * /app/history, their own activity list); a Business never sees the Individual pages (home, send, receive, swap, history).
 */
export function canLandOn(accountType: AccountTypeName, path: string): boolean {
  if (AUTH_PAGES.some((page) => under(path, page)) || under(path, CONTINUE_PATH)) return false;
  if (accountType === 'INDIVIDUAL') return !under(path, '/app') || under(path, '/app/history');
  return !INDIVIDUAL_PAGES.some((page) => under(path, page)) && !under(path, '/app/history');
}

/**
 * The destination right after any sign-in path (email + password, wallet, the verification link, the end of the
 * wallet step):
 * 1. A person who has not finished the wallet step goes to it, not home.
 * 2. A `?next=` / callback path is honoured only when it is a safe internal path this account type may see.
 * 3. Otherwise: their home.
 */
export function postAuthPath(input: {
  accountType: AccountTypeName;
  onboarded: boolean;
  next?: string | null;
}): string {
  if (!input.onboarded) return ONBOARDING_PATH;
  const next = safeNext(input.next);
  if (next && canLandOn(input.accountType, next)) return next;
  return getHomePath(input);
}

/** The address the sign-in forms send the browser to: /continue decides the rest on the server. */
export function continueUrl(next?: string | null): string {
  const safe = safeNext(next);
  return safe ? `${CONTINUE_PATH}?next=${encodeURIComponent(safe)}` : CONTINUE_PATH;
}
