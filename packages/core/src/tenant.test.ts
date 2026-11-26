import type { PrismaClient } from '@tidewire/db';
import { TenantScopeError } from '@tidewire/db';
import { createTestDb } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { orgClient, orgTransaction } from './tenant';
import { createOrgFixture, createVerifiedWallet, makeCtx } from './testing';
import type { OrgFixture } from './testing';

let db: PrismaClient;
let a: OrgFixture;
let b: OrgFixture;
beforeAll(async () => {
  db = createTestDb();
  [a, b] = await Promise.all([createOrgFixture(db), createOrgFixture(db)]);
  await Promise.all([createVerifiedWallet(db, a.orgId), createVerifiedWallet(db, b.orgId)]);
});
afterAll(async () => {
  await db.$disconnect();
});

const ctx = () => makeCtx(db, { kind: 'system' }).ctx;

describe('orgTransaction: every query inside is restricted to one organization', () => {
  it('reads see only that organization (a plain client sees both)', async () => {
    const both = await db.wallet.findMany({
      where: { organizationId: { in: [a.orgId, b.orgId] } },
    });
    expect(new Set(both.map((w) => w.organizationId))).toEqual(new Set([a.orgId, b.orgId]));
    const scoped = await orgTransaction(ctx(), a.orgId, (tx) =>
      tx.wallet.findMany({ where: { organizationId: { in: [a.orgId, b.orgId] } } }),
    );
    expect(scoped.map((w) => w.organizationId)).toEqual([a.orgId]);
  });

  it('writes are stamped with the organization, and naming another organization is refused', async () => {
    const created = await orgTransaction(ctx(), a.orgId, (tx) =>
      tx.wallet.create({
        data: {
          chainId: 31337,
          address: `0x${'ab'.repeat(20)}`,
          label: 'stamped',
          organizationId: a.orgId,
        },
      }),
    );
    expect(created.organizationId).toBe(a.orgId);
    await expect(
      orgTransaction(ctx(), a.orgId, (tx) =>
        tx.wallet.create({
          data: {
            chainId: 31337,
            address: `0x${'cd'.repeat(20)}`,
            label: 'x',
            organizationId: b.orgId,
          },
        }),
      ),
    ).rejects.toThrow(TenantScopeError);
  });

  it("cannot update or delete another organization's row (it is simply not there)", async () => {
    const theirs = await db.wallet.findFirstOrThrow({ where: { organizationId: b.orgId } });
    await expect(
      orgTransaction(ctx(), a.orgId, (tx) =>
        tx.wallet.update({ where: { id: theirs.id }, data: { label: 'pwned' } }),
      ),
    ).rejects.toThrow();
    const count = await orgTransaction(ctx(), a.orgId, (tx) =>
      tx.wallet.deleteMany({ where: { id: theirs.id } }),
    );
    expect(count.count).toBe(0);
    expect((await db.wallet.findUniqueOrThrow({ where: { id: theirs.id } })).label).toBe(
      'test wallet',
    );
  });

  it('refuses models that are not tenant data (User, Organization) inside it', async () => {
    await expect(orgTransaction(ctx(), a.orgId, (tx) => tx.user.findMany())).rejects.toThrow(
      /not tenant-scoped/,
    );
    await expect(
      orgTransaction(ctx(), a.orgId, (tx) => tx.organization.findMany()),
    ).rejects.toThrow(/not tenant-scoped/);
  });

  it('rolls back everything when the callback throws', async () => {
    await expect(
      orgTransaction(ctx(), a.orgId, async (tx) => {
        await tx.wallet.create({
          data: {
            chainId: 31337,
            address: `0x${'ef'.repeat(20)}`,
            label: 'rolled-back',
            organizationId: a.orgId,
          },
        });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.wallet.count({ where: { label: 'rolled-back' } })).toBe(0);
  });
});

describe('orgClient', () => {
  it('restricts reads outside a transaction', async () => {
    const rows = await orgClient(ctx(), b.orgId).wallet.findMany({
      where: { organizationId: { in: [a.orgId, b.orgId] } },
    });
    expect(new Set(rows.map((w) => w.organizationId))).toEqual(new Set([b.orgId]));
  });
});
