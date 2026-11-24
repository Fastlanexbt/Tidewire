import type { Actor, Role } from '../context';
import { ForbiddenError } from '../errors';

/**
 * Roles and permissions (SECURITY_AND_COMPLIANCE.md §3). A static map, tested exhaustively.
 * `PLATFORM_ADMIN` is separate (assertPlatformAdmin) and only grants /admin.
 */
export const PERMISSIONS = [
  'org:read',
  'org:update',
  'team:read',
  'team:manage',
  'wallets:manage',
  'recipients:read',
  'recipients:manage',
  'invoices:read',
  'invoices:manage',
  'links:read',
  'links:manage',
  'payments:read',
  'payouts:create',
  'payouts:approve',
  'reports:read',
  'reports:export',
  'audit:read',
  'group:manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLES: readonly Role[] = ['OWNER', 'ADMIN', 'FINANCE', 'VIEWER', 'GROUP_ADMIN'];

const READ_ONLY: readonly Permission[] = [
  'org:read',
  'team:read',
  'recipients:read',
  'invoices:read',
  'links:read',
  'payments:read',
  'reports:read',
];

const FINANCE_WRITE: readonly Permission[] = [
  'recipients:manage',
  'invoices:manage',
  'links:manage',
  'payouts:create',
  'reports:export',
];

const ADMIN_ONLY: readonly Permission[] = [
  'org:update',
  'team:manage',
  'wallets:manage',
  'payouts:approve',
  'audit:read',
];

export const ROLE_PERMISSIONS: Readonly<Record<Role, ReadonlySet<Permission>>> = {
  OWNER: new Set([...READ_ONLY, ...FINANCE_WRITE, ...ADMIN_ONLY]),
  ADMIN: new Set([...READ_ONLY, ...FINANCE_WRITE, ...ADMIN_ONLY]),
  FINANCE: new Set([...READ_ONLY, ...FINANCE_WRITE]),
  VIEWER: new Set(READ_ONLY),
  // GROUP_ADMIN sits on the parent organization and acts across every entity of the group.
  GROUP_ADMIN: new Set([...READ_ONLY, ...FINANCE_WRITE, ...ADMIN_ONLY, 'group:manage']),
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

/**
 * Throws ForbiddenError unless the context's actor is a signed-in member whose role has `permission`.
 * System actors (indexer, jobs) and public visitors never pass through authz.
 */
export function assert(ctx: { actor: Actor }, permission: Permission): void {
  const { actor } = ctx;
  if (actor.kind !== 'user' || !can(actor.role, permission)) {
    throw new ForbiddenError(`Missing permission: ${permission}`);
  }
}

/** PLATFORM_ADMIN access: only the admin actor, which the admin route builds after the 2FA check. */
export function assertPlatformAdmin(ctx: { actor: Actor }): void {
  if (ctx.actor.kind !== 'admin') throw new ForbiddenError('Platform admin only');
}

/**
 * Approval rule (SECURITY §3): the approver needs `payouts:approve` and must not be the requester.
 * Returns a reason code, or true when allowed.
 */
export function approvalDenial(
  actor: Actor,
  requestedById: string | null,
): 'not_a_member' | 'no_permission' | 'self_approval' | null {
  if (actor.kind !== 'user') return 'not_a_member';
  if (!can(actor.role, 'payouts:approve')) return 'no_permission';
  if (requestedById !== null && actor.userId === requestedById) return 'self_approval';
  return null;
}

/**
 * An ADMIN or GROUP_ADMIN may manage members but never touch an OWNER (SECURITY §3); only an OWNER may.
 * (The "cannot remove or demote the last OWNER" rule is enforced by the team service in M12.)
 */
export function canManageMember(actorRole: Role, targetRole: Role): boolean {
  if (!can(actorRole, 'team:manage')) return false;
  if (targetRole === 'OWNER' && actorRole !== 'OWNER') return false;
  return true;
}
