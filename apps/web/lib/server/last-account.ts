/**
 * "Land on the account you used last." Signing out deletes the session row, so the last-used account is also remembered in this
 * browser: a plain cookie holding only an organization id. It decides nothing by itself: it is honoured only when the person is
 * still a member of that organization (getMe checks), so a stale or edited value is ignored.
 */
export const LAST_ACCOUNT_COOKIE = 'tw_last_org';

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

export function lastAccountCookie(orgId: string, secure: boolean): string {
  return [
    `${LAST_ACCOUNT_COOKIE}=${encodeURIComponent(orgId)}`,
    'Path=/',
    `Max-Age=${ONE_YEAR_SECONDS}`,
    'SameSite=Lax',
    'HttpOnly',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}
