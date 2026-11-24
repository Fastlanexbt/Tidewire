import { describe, expect, it } from 'vitest';
import type { Actor, Role } from '../context';
import { ForbiddenError } from '../errors';
import {
  PERMISSIONS,
  ROLES,
  ROLE_PERMISSIONS,
  approvalDenial,
  assert,
  assertPlatformAdmin,
  can,
  canManageMember,
} from './permissions';
import type { Permission } from './permissions';

/**
 * The expected matrix, transcribed independently from SECURITY_AND_COMPLIANCE.md §3 (one row per permission,
 * columns OWNER, ADMIN, FINANCE, VIEWER, GROUP_ADMIN). The implementation is checked against this table.
 */
const EXPECTED: Record<
  Permission,
  [owner: boolean, admin: boolean, finance: boolean, viewer: boolean, groupAdmin: boolean]
> = {
  'org:read': [true, true, true, true, true],
  'org:update': [true, true, false, false, true],
  'team:read': [true, true, true, true, true],
  'team:manage': [true, true, false, false, true],
  'wallets:manage': [true, true, false, false, true],
  'recipients:read': [true, true, true, true, true],
  'recipients:manage': [true, true, true, false, true],
  'invoices:read': [true, true, true, true, true],
  'invoices:manage': [true, true, true, false, true],
  'links:read': [true, true, true, true, true],
  'links:manage': [true, true, true, false, true],
  'payments:read': [true, true, true, true, true],
  'payouts:create': [true, true, true, false, true],
  'payouts:approve': [true, true, false, false, true],
  'reports:read': [true, true, true, true, true],
  'reports:export': [true, true, true, false, true],
  'audit:read': [true, true, false, false, true],
  'group:manage': [false, false, false, false, true],
};
const COLUMN: Record<Role, number> = { OWNER: 0, ADMIN: 1, FINANCE: 2, VIEWER: 3, GROUP_ADMIN: 4 };

const user = (role: Role, userId = 'u1'): Actor => ({ kind: 'user', userId, role });

describe('permission matrix: every role × every permission', () => {
  it('covers every permission and every role', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...PERMISSIONS].sort());
    expect(Object.keys(ROLE_PERMISSIONS).sort()).toEqual([...ROLES].sort());
  });

  const cases = ROLES.flatMap((role) =>
    PERMISSIONS.map((permission) => [role, permission] as const),
  );
  it.each(cases)('%s × %s matches SECURITY §3', (role, permission) => {
    const expected = EXPECTED[permission][COLUMN[role]];
    expect(can(role, permission)).toBe(expected);
    if (expected) expect(() => assert({ actor: user(role) }, permission)).not.toThrow();
    else expect(() => assert({ actor: user(role) }, permission)).toThrow(ForbiddenError);
  });

  it('a VIEWER can read but never mutate', () => {
    const mutations = PERMISSIONS.filter((p) => !p.endsWith(':read'));
    for (const p of mutations) expect(can('VIEWER', p), p).toBe(false);
  });
});

describe('assert() for non-member actors', () => {
  it.each<Actor>([
    { kind: 'public' },
    { kind: 'system' },
    { kind: 'indexer' },
    { kind: 'reconciler' },
    { kind: 'provider' },
    { kind: 'admin', userId: 'a' },
  ])('rejects the $kind actor for every permission', (actor) => {
    for (const p of PERMISSIONS) expect(() => assert({ actor }, p), p).toThrow(ForbiddenError);
  });

  it('a ForbiddenError carries the 403 forbidden code', () => {
    try {
      assert({ actor: user('VIEWER') }, 'payouts:create');
    } catch (e) {
      expect(e).toBeInstanceOf(ForbiddenError);
      expect((e as ForbiddenError).code).toBe('forbidden');
      expect((e as ForbiddenError).status).toBe(403);
    }
  });
});

describe('assertPlatformAdmin', () => {
  it('only the admin actor passes (org roles, including OWNER, do not)', () => {
    expect(() => assertPlatformAdmin({ actor: { kind: 'admin', userId: 'a' } })).not.toThrow();
    for (const role of ROLES)
      expect(() => assertPlatformAdmin({ actor: user(role) }), role).toThrow(ForbiddenError);
    expect(() => assertPlatformAdmin({ actor: { kind: 'public' } })).toThrow(ForbiddenError);
  });
});

describe('approvalDenial: approver ≠ requester, and needs payouts:approve', () => {
  it('allows an OWNER or ADMIN who is not the requester', () => {
    expect(approvalDenial(user('OWNER', 'boss'), 'requester')).toBeNull();
    expect(approvalDenial(user('ADMIN', 'admin1'), 'requester')).toBeNull();
    expect(approvalDenial(user('GROUP_ADMIN', 'ga'), 'requester')).toBeNull();
  });

  it('denies self-approval, even for an OWNER', () => {
    expect(approvalDenial(user('OWNER', 'same'), 'same')).toBe('self_approval');
    expect(approvalDenial(user('ADMIN', 'same'), 'same')).toBe('self_approval');
  });

  it('denies FINANCE and VIEWER, and non-members', () => {
    expect(approvalDenial(user('FINANCE', 'f'), 'requester')).toBe('no_permission');
    expect(approvalDenial(user('VIEWER', 'v'), 'requester')).toBe('no_permission');
    expect(approvalDenial({ kind: 'system' }, 'requester')).toBe('not_a_member');
    expect(approvalDenial({ kind: 'public' }, 'requester')).toBe('not_a_member');
  });
});

describe('canManageMember: only an OWNER can touch an OWNER', () => {
  it('OWNER can manage anyone', () => {
    for (const target of ROLES) expect(canManageMember('OWNER', target), target).toBe(true);
  });

  it('ADMIN and GROUP_ADMIN can manage non-owners but never an OWNER', () => {
    for (const actor of ['ADMIN', 'GROUP_ADMIN'] as const) {
      expect(canManageMember(actor, 'OWNER'), actor).toBe(false);
      for (const target of ['ADMIN', 'FINANCE', 'VIEWER'] as const)
        expect(canManageMember(actor, target), `${actor}->${target}`).toBe(true);
    }
  });

  it('FINANCE and VIEWER cannot manage anyone', () => {
    for (const actor of ['FINANCE', 'VIEWER'] as const) {
      for (const target of ROLES)
        expect(canManageMember(actor, target), `${actor}->${target}`).toBe(false);
    }
  });
});
