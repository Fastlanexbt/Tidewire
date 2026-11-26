import type { PrismaClient } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { createTestDb, uid } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConflictError, EmailNotVerifiedError, ForbiddenError, NotFoundError } from '../errors';
import { ORG_ACCOUNT_CODES } from '../ledger';
import { createOrgFixture, makeCtx } from '../testing';
import { getMe, resolveActiveOrgId, setActiveOrg, updateMe } from './me';
import { createOrg, getCurrentOrg, updateCurrentOrg } from './orgs';
import { patchOrgBody, signupCompleteBody, signupDetailsSchema } from './schemas';
import { completeSignup, slugFor } from './signup';

let db: PrismaClient;
beforeAll(() => {
  db = createTestDb();
});
afterAll(async () => {
  await db.$disconnect();
});

async function newUser(label = 'person') {
  const id = uid(label);
  return db.user.create({
    data: { email: `${id}@tidewire.test`, name: 'Pat Person', emailVerified: true },
  });
}
const handle = () => uid('h').replace(/-/g, '_').toLowerCase().slice(0, 18);

describe.concurrent('signup creates the organization', () => {
  it('Individual: a PERSONAL org with exactly one OWNER member, ledger accounts, and the @handle on the user', async () => {
    const user = await newUser();
    const h = handle();
    const r = await completeSignup(db, user.id, {
      accountType: 'INDIVIDUAL',
      country: 'NG',
      handle: h,
    });
    expect(r.created).toBe(true);
    expect(r.organization).toMatchObject({
      accountType: 'INDIVIDUAL',
      country: 'NG',
      name: 'Pat Person',
    });
    expect(r.organization.slug).toMatch(/^[a-z0-9_-]+-[0-9a-f]{6}$/);
    const members = await db.membership.findMany({ where: { organizationId: r.organization.id } });
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({ userId: user.id, role: 'OWNER' });
    expect(await db.ledgerAccount.count({ where: { organizationId: r.organization.id } })).toBe(
      ORG_ACCOUNT_CODES.length,
    );
    expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({
      handle: h,
      country: 'NG',
    });
  });

  it('Business: its own named organization, no @handle on the user', async () => {
    const user = await newUser();
    const r = await completeSignup(db, user.id, {
      accountType: 'BUSINESS',
      country: 'KE',
      businessName: 'Acme Studio Ltd',
    });
    expect(r.organization).toMatchObject({
      accountType: 'BUSINESS',
      name: 'Acme Studio Ltd',
      country: 'KE',
    });
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).handle).toBeNull();
    expect(await db.ledgerAccount.count({ where: { organizationId: r.organization.id } })).toBe(
      ORG_ACCOUNT_CODES.length,
    );
  });

  it('is idempotent: a second call (replay or retry) returns the same organization and creates nothing', async () => {
    const user = await newUser();
    const first = await completeSignup(db, user.id, {
      accountType: 'BUSINESS',
      country: 'GH',
      businessName: 'Once Ltd',
    });
    const second = await completeSignup(db, user.id, {
      accountType: 'BUSINESS',
      country: 'GH',
      businessName: 'Twice Ltd',
    });
    expect(second.created).toBe(false);
    expect(second.organization.id).toBe(first.organization.id);
    expect(await db.membership.count({ where: { userId: user.id } })).toBe(1);
  });

  it('a TAKEN handle is a conflict and leaves nothing behind (no org, no membership)', async () => {
    const h = handle();
    const a = await newUser();
    await completeSignup(db, a.id, { accountType: 'INDIVIDUAL', country: 'US', handle: h });
    const b = await newUser();
    await expect(
      completeSignup(db, b.id, { accountType: 'INDIVIDUAL', country: 'US', handle: h }),
    ).rejects.toThrow(ConflictError);
    expect(await db.membership.count({ where: { userId: b.id } })).toBe(0);
    expect((await db.user.findUniqueOrThrow({ where: { id: b.id } })).handle).toBeNull();
  });

  it('a handle held by an ORGANIZATION is taken too (one namespace)', async () => {
    const h = handle();
    await db.organization.create({ data: { name: 'Handle Co', slug: uid('s'), handle: h } });
    const user = await newUser();
    await expect(
      completeSignup(db, user.id, { accountType: 'INDIVIDUAL', country: 'US', handle: h }),
    ).rejects.toThrow(ConflictError);
  });

  it('an unknown user is not found', async () => {
    await expect(
      completeSignup(db, 'no-such-user', {
        accountType: 'BUSINESS',
        country: 'US',
        businessName: 'X Co',
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it('slugs are ASCII, readable and unique', () => {
    expect(slugFor('Café Münster & Söhne!')).toMatch(/^cafe-munster-sohne-[0-9a-f]{6}$/);
    expect(slugFor('???')).toMatch(/^org-[0-9a-f]{6}$/);
    expect(slugFor('Same')).not.toBe(slugFor('Same'));
  });
});

describe('signup input schemas (Global is post-hackathon and not accepted)', () => {
  it('accepts Individual and Business details, normalizing country and handle', () => {
    expect(
      signupDetailsSchema.parse({ accountType: 'INDIVIDUAL', country: 'ng', handle: '@Ada_L' }),
    ).toEqual({
      accountType: 'INDIVIDUAL',
      country: 'NG',
      handle: 'ada_l',
    });
    expect(
      signupDetailsSchema.parse({ accountType: 'BUSINESS', country: 'KE', businessName: ' Acme ' }),
    ).toMatchObject({ businessName: 'Acme' });
  });

  it('rejects GLOBAL, a missing handle, a reserved handle, a bad country and a one-letter business name', () => {
    expect(
      signupDetailsSchema.safeParse({ accountType: 'GLOBAL', country: 'US', businessName: 'Group' })
        .success,
    ).toBe(false);
    expect(
      signupDetailsSchema.safeParse({ accountType: 'INDIVIDUAL', country: 'US' }).success,
    ).toBe(false);
    expect(
      signupDetailsSchema.safeParse({ accountType: 'INDIVIDUAL', country: 'US', handle: 'admin' })
        .success,
    ).toBe(false);
    expect(
      signupDetailsSchema.safeParse({
        accountType: 'INDIVIDUAL',
        country: 'XX',
        handle: 'valid_one',
      }).success,
    ).toBe(false);
    expect(
      signupDetailsSchema.safeParse({ accountType: 'BUSINESS', country: 'US', businessName: 'A' })
        .success,
    ).toBe(false);
  });

  it('the recovery body also takes an optional person name', () => {
    expect(
      signupCompleteBody.parse({
        accountType: 'BUSINESS',
        country: 'US',
        businessName: 'Acme',
        name: 'Pat Person',
      }).name,
    ).toBe('Pat Person');
  });

  it('patch body: a threshold is a positive decimal string or null; an empty patch is refused; unknown keys are refused', () => {
    expect(patchOrgBody.parse({ approvalThreshold: '500.00' }).approvalThreshold).toBe('500.00');
    expect(patchOrgBody.parse({ approvalThreshold: null }).approvalThreshold).toBeNull();
    for (const bad of [
      { approvalThreshold: '0' },
      { approvalThreshold: 'abc' },
      { approvalThreshold: '-5' },
      {},
      { surprise: 1 },
    ]) {
      expect(patchOrgBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    expect(patchOrgBody.parse({ invoicePrefix: 'acme' }).invoicePrefix).toBe('ACME');
  });
});

describe.concurrent('organizations', () => {
  it('createOrg: a BUSINESS org for the signed-in user with OWNER membership, ledger accounts and an audit row', async () => {
    const user = await newUser();
    const ctx = makeCtx(db, { kind: 'user', userId: user.id, role: 'VIEWER', emailVerified: true });
    const org = await createOrg(ctx.ctx, { name: 'Second Venture', country: 'RW' });
    expect(org).toMatchObject({
      name: 'Second Venture',
      accountType: 'BUSINESS',
      country: 'RW',
      approvalThresholdUnits: null,
    });
    expect(
      await db.membership.findFirstOrThrow({ where: { organizationId: org.id } }),
    ).toMatchObject({ userId: user.id, role: 'OWNER' });
    expect(await db.ledgerAccount.count({ where: { organizationId: org.id } })).toBe(
      ORG_ACCOUNT_CODES.length,
    );
    expect(
      await db.auditLog.count({ where: { organizationId: org.id, action: 'org.created' } }),
    ).toBe(1);
  });

  it('createOrg refuses an unverified user and a non-user actor', async () => {
    const user = await newUser();
    const unverified = makeCtx(db, {
      kind: 'user',
      userId: user.id,
      role: 'OWNER',
      emailVerified: false,
    });
    await expect(createOrg(unverified.ctx, { name: 'Nope Ltd' })).rejects.toThrow(
      EmailNotVerifiedError,
    );
    const unknown = makeCtx(db, { kind: 'user', userId: user.id, role: 'OWNER' }); // status unknown: strict
    await expect(createOrg(unknown.ctx, { name: 'Nope Ltd' })).rejects.toThrow(
      EmailNotVerifiedError,
    );
    await expect(
      createOrg(makeCtx(db, { kind: 'public' }).ctx, { name: 'Nope Ltd' }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('getCurrentOrg and updateCurrentOrg: OWNER/ADMIN update (money as a string, audited); FINANCE and VIEWER only read', async () => {
    const f = await createOrgFixture(db, {
      members: { owner: 'OWNER', admin: 'ADMIN', finance: 'FINANCE', viewer: 'VIEWER' },
    });
    const as = (label: string, role: 'OWNER' | 'ADMIN' | 'FINANCE' | 'VIEWER') =>
      makeCtx(db, { kind: 'user', userId: f.userIds[label] as string, role }, f.orgId).ctx;

    const updated = await updateCurrentOrg(as('owner', 'OWNER'), {
      name: 'Renamed Ltd',
      invoicePrefix: 'RN',
      approvalThreshold: '1250.50',
    });
    expect(updated).toMatchObject({
      name: 'Renamed Ltd',
      invoicePrefix: 'RN',
      approvalThresholdUnits: '1250500000',
      approvalThresholdDisplay: '1,250.50',
    });
    expect(
      decimalToBigInt(
        (await db.organization.findUniqueOrThrow({ where: { id: f.orgId } }))
          .approvalThresholdUnits as never,
      ),
    ).toBe(1_250_500_000n);
    expect(
      (await updateCurrentOrg(as('admin', 'ADMIN'), { approvalThreshold: null }))
        .approvalThresholdUnits,
    ).toBeNull();
    expect(
      await db.auditLog.count({ where: { organizationId: f.orgId, action: 'org.updated' } }),
    ).toBe(2);

    for (const [label, role] of [
      ['finance', 'FINANCE'],
      ['viewer', 'VIEWER'],
    ] as const) {
      await expect(updateCurrentOrg(as(label, role), { name: 'Hacked' }), role).rejects.toThrow(
        ForbiddenError,
      );
      expect((await getCurrentOrg(as(label, role))).name).toBe('Renamed Ltd');
    }
  });

  it('the active organization comes only from the caller (a context for org A never reads org B)', async () => {
    const a = await createOrgFixture(db);
    const b = await createOrgFixture(db);
    const ctxA = makeCtx(
      db,
      { kind: 'user', userId: a.userIds.owner as string, role: 'OWNER' },
      a.orgId,
    ).ctx;
    expect((await getCurrentOrg(ctxA)).id).toBe(a.orgId);
    expect((await getCurrentOrg(ctxA)).id).not.toBe(b.orgId);
  });
});

describe.concurrent('me and the active organization', () => {
  it('getMe lists memberships with roles and picks the first org by default', async () => {
    const f = await createOrgFixture(db);
    const userId = f.userIds.owner as string;
    const second = await createOrg(
      makeCtx(db, { kind: 'user', userId, role: 'OWNER', emailVerified: true }).ctx,
      { name: 'Another Ltd' },
    );
    const me = await getMe(db, userId, null);
    expect(me.user).toMatchObject({ id: userId, emailVerified: false });
    expect(me.memberships.map((m) => [m.org.id, m.role])).toEqual([
      [f.orgId, 'OWNER'],
      [second.id, 'OWNER'],
    ]);
    expect(me.activeOrgId).toBe(f.orgId);
    expect((await getMe(db, userId, second.id)).activeOrgId).toBe(second.id);
    expect((await getMe(db, userId, 'org-i-left')).activeOrgId).toBe(f.orgId); // a stale active org falls back
  });

  it('updateMe changes the name only', async () => {
    const user = await newUser();
    const ctx = makeCtx(db, { kind: 'user', userId: user.id, role: 'OWNER' });
    const me = await updateMe(ctx.ctx, { name: 'New Name' }, null);
    expect(me.user.name).toBe('New Name');
    expect(me.user.email).toBe(user.email);
  });

  it('setActiveOrg stores it on the session, and a non-member gets "not found" (no hint the org exists)', async () => {
    const mine = await createOrgFixture(db);
    const theirs = await createOrgFixture(db);
    const userId = mine.userIds.owner as string;
    const session = await db.session.create({
      data: { userId, token: uid('tok'), expiresAt: new Date(Date.now() + 3_600_000) },
    });
    const ctx = makeCtx(db, { kind: 'user', userId, role: 'OWNER' }).ctx;
    await expect(setActiveOrg(ctx, { orgId: theirs.orgId, sessionId: session.id })).rejects.toThrow(
      NotFoundError,
    );
    expect(
      (await db.session.findUniqueOrThrow({ where: { id: session.id } })).activeOrganizationId,
    ).toBeNull();
    await setActiveOrg(ctx, { orgId: mine.orgId, sessionId: session.id });
    expect(
      (await db.session.findUniqueOrThrow({ where: { id: session.id } })).activeOrganizationId,
    ).toBe(mine.orgId);
  });

  it("setActiveOrg cannot touch another user's session", async () => {
    const mine = await createOrgFixture(db);
    const other = await createOrgFixture(db);
    const victim = await db.session.create({
      data: {
        userId: other.userIds.owner as string,
        token: uid('tok'),
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    const ctx = makeCtx(db, {
      kind: 'user',
      userId: mine.userIds.owner as string,
      role: 'OWNER',
    }).ctx;
    await setActiveOrg(ctx, { orgId: mine.orgId, sessionId: victim.id });
    expect(
      (await db.session.findUniqueOrThrow({ where: { id: victim.id } })).activeOrganizationId,
    ).toBeNull();
  });

  it('resolveActiveOrgId prefers the session choice only while the user is still a member', () => {
    const members = [{ organization: { id: 'a' } }, { organization: { id: 'b' } }];
    expect(resolveActiveOrgId(members, 'b')).toBe('b');
    expect(resolveActiveOrgId(members, 'zzz')).toBe('a');
    expect(resolveActiveOrgId(members, null)).toBe('a');
    expect(resolveActiveOrgId([], 'a')).toBeNull();
  });
});
