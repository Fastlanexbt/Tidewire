import { getMe, listWallets } from '@tidewire/core';
import type { Ctx, MeView } from '@tidewire/core';
import { serviceCtx } from '@tidewire/core/system';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getApiDeps, readSession } from '@/lib/api';
import type { ApiDeps, SessionInfo } from '@/lib/api';
import { getHomePath, postAuthPath, START_PATH } from '@/lib/home-path';
import { LAST_ACCOUNT_COOKIE } from './last-account';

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

/**
 * The person's profile and accounts, with the ACTIVE account decided in one place for pages and API alike: the session's own
 * choice, else the account used last in this browser (cookie), else on another device (their latest session), else the first.
 * When the session had not chosen yet, the answer is stored on it, so the API (which reads the session) agrees with the page.
 */
async function resolveMe(deps: ApiDeps, session: SessionInfo): Promise<MeView> {
  const remembered = (await cookies()).get(LAST_ACCOUNT_COOKIE)?.value ?? null;
  const own = session.session.activeOrganizationId;
  const me = await getMe(deps.db, session.user.id, own ?? remembered);
  if (me.activeOrgId && me.activeOrgId !== own) {
    await deps.db.session
      .updateMany({
        where: { id: session.session.id, userId: session.user.id },
        data: { activeOrganizationId: me.activeOrgId },
      })
      .catch(() => undefined); // best effort: the page still renders for the right account
  }
  return me;
}
export async function requireUser(): Promise<SignedIn> {
  // Read the request headers FIRST: that is what tells Next this page is dynamic (per request). Anything that
  // could throw before it, such as reading the environment, would be taken as a prerender failure at build time.
  const requestHeaders = await headers();
  const deps = getApiDeps();
  const session = await readSession(deps.auth, requestHeaders);
  if (!session) redirect('/login');
  if (!session.user.emailVerified) redirect('/verify-email');

  const me = await resolveMe(deps, session);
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
 * wrong page: a signed-in person who has not set their account up yet goes to the one short setup step (/start); an Individual
 * on a Business page (or a Business on the Individual home) is sent to their own home. The wallet step is optional and never
 * stands in the way.
 */
export async function requireAccount(kind: 'INDIVIDUAL' | 'BUSINESS'): Promise<SignedIn> {
  const signedIn = await requireUser();
  const { active } = signedIn;
  if (!active) redirect(START_PATH);
  const individual = active.org.accountType === 'INDIVIDUAL';
  if (individual !== (kind === 'INDIVIDUAL')) redirect(getHomePath(active.org));
  return signedIn;
}

/**
 * /login and /register for someone who is already signed in with a verified email: straight to their home (or a safe ?next=),
 * or to the setup step when their account is not set up yet. A signed-in person whose email is NOT verified stays on the page,
 * so they can sign in as someone else; the verify-email page already explains what to do.
 */
export async function redirectIfSignedIn(next?: string | null): Promise<void> {
  const requestHeaders = await headers();
  const deps = getApiDeps();
  const session = await readSession(deps.auth, requestHeaders);
  if (!session?.user.emailVerified) return;
  const me = await resolveMe(deps, session);
  const active = me.memberships.find((m) => m.org.id === me.activeOrgId) ?? null;
  if (!active) redirect(START_PATH);
  redirect(postAuthPath({ accountType: active.org.accountType, next }));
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
