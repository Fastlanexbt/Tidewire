import { getMe, isOnboarded, listWallets } from '@tidewire/core';
import type { Ctx, MeView } from '@tidewire/core';
import { serviceCtx } from '@tidewire/core/system';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getApiDeps, readSession } from '@/lib/api';
import type { ApiDeps, SessionInfo } from '@/lib/api';
import { CONTINUE_PATH, getHomePath, ONBOARDING_PATH, postAuthPath } from '@/lib/home-path';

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

/**
 * A page that belongs to one kind of account. Checked on the server before anything renders, so there is no flash of the
 * wrong page: a person who has not finished the wallet step goes to it; an Individual on a Business page (or a Business on
 * the Individual home) is sent to their own home.
 */
export async function requireAccount(kind: 'INDIVIDUAL' | 'BUSINESS'): Promise<SignedIn> {
  const signedIn = await requireUser();
  const { active, deps, me } = signedIn;
  // No organization: /continue explains it (and does not redirect again).
  if (!active) redirect(CONTINUE_PATH);
  if (!(await isOnboarded(deps.db, me.user.id))) redirect(ONBOARDING_PATH);
  const individual = active.org.accountType === 'INDIVIDUAL';
  if (individual !== (kind === 'INDIVIDUAL')) redirect(getHomePath(active.org));
  return signedIn;
}

/**
 * /login and /register for someone who is already signed in with a verified email: straight to their home (or the wallet
 * step, or a safe ?next=). A signed-in person whose email is NOT verified stays on the page, so they can sign in as someone
 * else; the verify-email page already explains what to do.
 */
export async function redirectIfSignedIn(next?: string | null): Promise<void> {
  const requestHeaders = await headers();
  const deps = getApiDeps();
  const session = await readSession(deps.auth, requestHeaders);
  if (!session?.user.emailVerified) return;
  const me = await getMe(deps.db, session.user.id, session.session.activeOrganizationId);
  const active = me.memberships.find((m) => m.org.id === me.activeOrgId) ?? null;
  if (!active) return;
  redirect(
    postAuthPath({
      accountType: active.org.accountType,
      onboarded: await isOnboarded(deps.db, session.user.id),
      next,
    }),
  );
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
