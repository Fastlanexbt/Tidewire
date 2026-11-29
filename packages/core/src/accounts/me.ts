import type { DbClient, Organization, OrgRole, User } from '@tidewire/db';
import { userIdOf } from '../authz';
import type { Ctx } from '../context';
import { NotFoundError } from '../errors';
import { toOrgView } from './orgs';
import type { OrgView } from './orgs';

/** The signed-in person: profile, memberships and the active organization (API_SPECIFICATION §2). */

export interface MeView {
  user: {
    id: string;
    email: string;
    name: string;
    emailVerified: boolean;
    handle: string | null;
    country: string | null;
  };
  memberships: { org: OrgView; role: OrgRole }[];
  activeOrgId: string | null;
}

type MemberRow = { role: OrgRole; organization: Organization };

function toMe(user: User, members: MemberRow[], activeOrgId: string | null): MeView {
  return {
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      emailVerified: user.emailVerified,
      handle: user.handle,
      country: user.country,
    },
    memberships: members.map((m) => ({ org: toOrgView(m.organization), role: m.role })),
    activeOrgId,
  };
}

async function membershipsOf(db: DbClient, userId: string): Promise<MemberRow[]> {
  return db.membership.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    include: { organization: true },
  });
}

/** The session's active organization if the user still belongs to it, else their first organization. */
export function resolveActiveOrgId(
  members: { organization: { id: string } }[],
  sessionActive: string | null,
): string | null {
  if (sessionActive && members.some((m) => m.organization.id === sessionActive))
    return sessionActive;
  return members[0]?.organization.id ?? null;
}

/**
 * A session that has not chosen an account yet (a new sign-in) starts on the account the person used LAST: the active
 * organization of their most recently used session, if they still belong to it. Only asked when there is a real choice
 * (two or more accounts), so a person with one account costs no extra query.
 */
async function lastUsedOrgId(
  db: DbClient,
  userId: string,
  members: MemberRow[],
): Promise<string | null> {
  if (members.length < 2) return null;
  const recent = await db.session.findFirst({
    where: { userId, activeOrganizationId: { not: null } },
    orderBy: { updatedAt: 'desc' },
    select: { activeOrganizationId: true },
  });
  const id = recent?.activeOrganizationId ?? null;
  return id && members.some((m) => m.organization.id === id) ? id : null;
}

export async function getMe(
  db: DbClient,
  userId: string,
  sessionActiveOrgId: string | null,
): Promise<MeView> {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError('User not found');
  const members = await membershipsOf(db, userId);
  const sessionOrg = members.some((m) => m.organization.id === sessionActiveOrgId)
    ? sessionActiveOrgId
    : await lastUsedOrgId(db, userId, members);
  return toMe(user, members, resolveActiveOrgId(members, sessionOrg));
}

export async function updateMe(
  ctx: Ctx,
  patch: { name: string },
  sessionActiveOrgId: string | null,
): Promise<MeView> {
  const userId = userIdOf(ctx);
  const user = await ctx.db.user.update({ where: { id: userId }, data: { name: patch.name } });
  const members = await membershipsOf(ctx.db, userId);
  return toMe(user, members, resolveActiveOrgId(members, sessionActiveOrgId));
}

/**
 * Makes `orgId` the session's active organization. A non-member gets "not found": no hint that the
 * organization exists.
 */
export async function setActiveOrg(
  ctx: Ctx,
  input: { orgId: string; sessionId: string },
): Promise<{ activeOrgId: string }> {
  const userId = userIdOf(ctx);
  const membership = await ctx.db.membership.findUnique({
    where: { organizationId_userId: { organizationId: input.orgId, userId } },
    select: { id: true },
  });
  if (!membership) throw new NotFoundError('Organization not found');
  await ctx.db.session.updateMany({
    where: { id: input.sessionId, userId },
    data: { activeOrganizationId: input.orgId },
  });
  return { activeOrgId: input.orgId };
}
