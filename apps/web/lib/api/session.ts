import type { Auth } from '../auth';

export interface SessionInfo {
  user: { id: string; email: string; name: string; emailVerified: boolean };
  session: { id: string; activeOrganizationId: string | null };
}

/**
 * Reads the Better Auth session from the request cookies. Null when there is none (or it expired).
 *
 * Always checks the DATABASE (`disableCookieCache`). Better Auth's signed cookie cache would let a signed-out
 * or revoked session keep working for up to 5 minutes (SECURITY §4: sessions are revocable), so only the
 * middleware's optimistic redirect uses the cache; every API handler gets the authoritative answer.
 */
export async function readSession(auth: Auth, headers: Headers): Promise<SessionInfo | null> {
  const result = await auth.api.getSession({ headers, query: { disableCookieCache: true } });
  if (!result) return null;
  const extra = result.session as { activeOrganizationId?: string | null };
  return {
    user: {
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
      emailVerified: result.user.emailVerified,
    },
    session: { id: result.session.id, activeOrganizationId: extra.activeOrganizationId ?? null },
  };
}
