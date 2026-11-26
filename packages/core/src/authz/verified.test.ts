import type { PrismaClient } from '@tidewire/db';
import { createTestDb } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EmailNotVerifiedError } from '../errors';
import { createOrgFixture, makeCtx, newPayment } from '../testing';
import { requireVerifiedEmail } from './verified';

describe('requireVerifiedEmail (SECURITY §4: no money objects before the email is verified)', () => {
  const user = (emailVerified?: boolean) => ({
    actor: { kind: 'user' as const, userId: 'u', role: 'OWNER' as const, emailVerified },
  });

  it('lets a verified user through', () => {
    expect(() => requireVerifiedEmail(user(true))).not.toThrow();
    expect(() => requireVerifiedEmail(user(true), { strict: true })).not.toThrow();
  });

  it('refuses an explicitly unverified user, in both modes', () => {
    expect(() => requireVerifiedEmail(user(false))).toThrow(EmailNotVerifiedError);
    expect(() => requireVerifiedEmail(user(false), { strict: true })).toThrow(
      EmailNotVerifiedError,
    );
  });

  it('an UNKNOWN status is only refused in strict mode (route handlers use strict)', () => {
    expect(() => requireVerifiedEmail(user(undefined))).not.toThrow();
    expect(() => requireVerifiedEmail(user(undefined), { strict: true })).toThrow(
      EmailNotVerifiedError,
    );
  });

  it('does not gate non-user actors (indexer, system, public checkout, admin)', () => {
    for (const actor of [
      { kind: 'indexer' },
      { kind: 'system' },
      { kind: 'public' },
      { kind: 'admin', userId: 'a' },
    ] as const) {
      expect(() => requireVerifiedEmail({ actor }, { strict: true }), actor.kind).not.toThrow();
    }
  });

  it('carries the 403 email_not_verified code', () => {
    try {
      requireVerifiedEmail(user(false));
      expect.unreachable();
    } catch (e) {
      expect(e).toMatchObject({ code: 'email_not_verified', status: 403 });
    }
  });
});

describe('the guard is wired into payment creation', () => {
  let db: PrismaClient;
  beforeAll(() => {
    db = createTestDb();
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  it('an UNVERIFIED user cannot create a payment; a verified one can', async () => {
    const org = await createOrgFixture(db);
    const userId = org.userIds.owner as string;
    const unverified = makeCtx(
      db,
      { kind: 'user', userId, role: 'OWNER', emailVerified: false },
      org.orgId,
    );
    await expect(
      newPayment(unverified, org.orgId, {
        direction: 'OUT',
        kind: 'PAYOUT',
        initialStatus: 'DRAFT',
      }),
    ).rejects.toThrow(EmailNotVerifiedError);
    expect(await db.payment.count({ where: { organizationId: org.orgId } })).toBe(0);

    const verified = makeCtx(
      db,
      { kind: 'user', userId, role: 'OWNER', emailVerified: true },
      org.orgId,
    );
    await expect(
      newPayment(verified, org.orgId, { direction: 'OUT', kind: 'PAYOUT', initialStatus: 'DRAFT' }),
    ).resolves.toBeDefined();
  });
});
