import { getMe, listWallets } from '@tidewire/core';
import type { Ctx, MeView } from '@tidewire/core';
import { serviceCtx } from '@tidewire/core/system';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getApiDeps, readSession } from '@/lib/api';
import type { ApiDeps, SessionInfo } from '@/lib/api';

/**
 * Server components: the AUTHORITATIVE session check (the middleware only gates optimistically from the cookie).
 * No session sends the visitor to /login; an unverified email sends them to /verify-email.
 */
export interface SignedIn {
  deps: ApiDeps;
  session: SessionInfo;
  me: MeView;
  /** A service context for the active organization (null if the user has none). */
  ctx: Ctx | null;
  active: MeView['memberships'][number] | null;
}

export async function requireUser(): Promise<SignedIn> {
  // Read the request headers FIRST: that is what tells Next this page is dynamic (per request). Anything that
  // could throw before it, such as reading the environment, would be taken as a prerender failure at build time.
  const requestHeaders = await headers();
  const deps = getApiDeps();
  const session = await readSession(deps.auth, requestHeaders);
  if (!session) redirect('/login');
  if (!session.user.emailVerified) redirect('/verify-email');

  const me = await getMe(deps.db, session.user.id, session.session.activeOrganizationId);
  const active = me.memberships.find((m) => m.org.id === me.activeOrgId) ?? null;
  const ctx = active
    ? serviceCtx(
        {
          actor: { kind: 'user', userId: session.user.id, role: active.role, emailVerified: true },
          orgId: active.org.id,
        },
        deps.db,
      )
    : null;
  return { deps, session, me, ctx, active };
}

/** The active organization's wallets, as plain data for a component (no signatures, no internal fields). */
export async function walletsFor(signedIn: SignedIn) {
  if (!signedIn.ctx) return [];
  const rows = await listWallets(signedIn.ctx);
  return rows.map((w) => ({
    id: w.id,
    address: w.address,
    label: w.label,
    kind: w.kind,
    isReceiving: w.isReceiving,
    verified: w.verifiedAt !== null,
  }));
}
