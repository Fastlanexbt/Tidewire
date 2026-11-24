import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TenantScopeError, forOrg } from '../src/index';
import { createTestDb, uid } from '../src/testing';
import { createOrg, createUser, paymentData, randomAddress, randomRef } from './fixtures';

let db: PrismaClient;
let a: { orgId: string; customerId: string; invoiceId: string };
let b: { orgId: string; customerId: string; invoiceId: string };

async function seedTenant(label: string) {
  const org = await createOrg(db, label);
  const customer = await db.customer.create({
    data: { organizationId: org.id, name: `${label} customer` },
  });
  const invoice = await db.invoice.create({
    data: {
      organizationId: org.id,
      customerId: customer.id,
      publicId: uid('pub'),
      number: 'INV-0001',
      issueDate: new Date(),
      dueDate: new Date(),
      subtotalUnits: '100',
      totalUnits: '100',
      createdById: 'seed',
      lineItems: {
        create: [
          {
            position: 1,
            description: 'x',
            quantityMilli: 1000,
            unitPriceUnits: '100',
            amountUnits: '100',
          },
        ],
      },
    },
  });
  return { orgId: org.id, customerId: customer.id, invoiceId: invoice.id };
}

beforeAll(async () => {
  db = createTestDb();
  [a, b] = await Promise.all([seedTenant('Tenant A'), seedTenant('Tenant B')]);
});
afterAll(async () => {
  await db.$disconnect();
});

describe('forOrg: reads', () => {
  it("returns only the organization's own rows", async () => {
    const rows = await forOrg(db, a.orgId).customer.findMany({
      where: { id: { in: [a.customerId, b.customerId] } },
    });
    expect(rows.map((r) => r.id)).toEqual([a.customerId]);
  });

  it("cannot read another organization's row by id (findUnique, findFirst, count)", async () => {
    const scoped = forOrg(db, a.orgId);
    expect(await scoped.customer.findUnique({ where: { id: b.customerId } })).toBeNull();
    expect(await scoped.customer.findFirst({ where: { id: b.customerId } })).toBeNull();
    expect(await scoped.customer.count({ where: { id: b.customerId } })).toBe(0);
    expect(await scoped.invoice.findUnique({ where: { id: b.invoiceId } })).toBeNull();
  });

  it("cannot be widened by the caller's own filter (explicit organizationId, OR)", async () => {
    const scoped = forOrg(db, a.orgId);
    expect(await scoped.customer.findMany({ where: { organizationId: b.orgId } })).toEqual([]);
    const widened = await scoped.customer.findMany({
      where: { OR: [{ organizationId: b.orgId }, { id: b.customerId }] },
    });
    expect(widened).toEqual([]);
  });

  it('scopes child tables through their parent (InvoiceLineItem, via invoice)', async () => {
    const scoped = forOrg(db, a.orgId);
    const mine = await scoped.invoiceLineItem.findMany({ where: { invoiceId: a.invoiceId } });
    expect(mine).toHaveLength(1);
    expect(await scoped.invoiceLineItem.findMany({ where: { invoiceId: b.invoiceId } })).toEqual(
      [],
    );
  });
});

describe('forOrg: writes', () => {
  it("cannot update or delete another organization's row", async () => {
    const scoped = forOrg(db, a.orgId);
    expect(
      (await scoped.customer.updateMany({ where: { id: b.customerId }, data: { name: 'hacked' } }))
        .count,
    ).toBe(0);
    await expect(
      scoped.customer.update({ where: { id: b.customerId }, data: { name: 'hacked' } }),
    ).rejects.toThrow();
    expect((await scoped.customer.deleteMany({ where: { id: b.customerId } })).count).toBe(0);
    await expect(scoped.customer.delete({ where: { id: b.customerId } })).rejects.toThrow();
    expect((await db.customer.findUniqueOrThrow({ where: { id: b.customerId } })).name).toBe(
      'Tenant B customer',
    );
  });

  it('create sets the organization automatically, and refuses another organization', async () => {
    const scoped = forOrg(db, a.orgId);
    const made = await scoped.customer.create({ data: { name: 'auto-org' } as never });
    expect(made.organizationId).toBe(a.orgId);
    await expect(
      scoped.customer.create({ data: { name: 'sneaky', organizationId: b.orgId } as never }),
    ).rejects.toThrow(TenantScopeError);
  });

  it('createMany stamps every row; one foreign row rejects the batch', async () => {
    const scoped = forOrg(db, a.orgId);
    await scoped.customer.createMany({ data: [{ name: 'm1' }, { name: 'm2' }] as never });
    const stamped = await db.customer.findMany({
      where: { name: { in: ['m1', 'm2'] }, organizationId: a.orgId },
    });
    expect(stamped).toHaveLength(2);
    await expect(
      scoped.customer.createMany({
        data: [{ name: 'ok' }, { name: 'bad', organizationId: b.orgId }] as never,
      }),
    ).rejects.toThrow(TenantScopeError);
  });

  it("upsert cannot modify another organization's row", async () => {
    const scoped = forOrg(db, a.orgId);
    // The scoped `where` does not match B's row, so this takes the create path (a new row owned by A).
    const result = await scoped.customer
      .upsert({
        where: { id: b.customerId },
        create: { name: 'created-by-upsert' } as never,
        update: { name: 'hacked' },
      })
      .catch((e: unknown) => e);
    expect((await db.customer.findUniqueOrThrow({ where: { id: b.customerId } })).name).toBe(
      'Tenant B customer',
    );
    if (typeof result === 'object' && result !== null && 'organizationId' in result) {
      expect(result.organizationId).toBe(a.orgId);
    }
  });

  it('child tables cannot be created through forOrg(); write them via the parent', async () => {
    await expect(
      forOrg(db, a.orgId).invoiceLineItem.create({
        data: {
          invoiceId: a.invoiceId,
          position: 2,
          description: 'y',
          quantityMilli: 1000,
          unitPriceUnits: '1',
          amountUnits: '1',
        },
      }),
    ).rejects.toThrow(TenantScopeError);
  });
});

describe('forOrg: guard rails', () => {
  it('refuses models that are not tenant-scoped (User, ChainEvent, LedgerTransaction)', async () => {
    const scoped = forOrg(db, a.orgId);
    await expect(scoped.user.findMany()).rejects.toThrow(/not tenant-scoped/);
    await expect(scoped.chainEvent.findMany()).rejects.toThrow(/not tenant-scoped/);
    await expect(scoped.ledgerTransaction.findMany()).rejects.toThrow(/not tenant-scoped/);
  });

  it('UnmatchedIncoming is tenant-scoped: a merchant only sees its own stray transfers', async () => {
    const make = async (orgId: string) => {
      const payment = await db.payment.create({ data: paymentData(orgId) });
      const event = await db.chainEvent.create({
        data: {
          chainId: 31337,
          contract: randomAddress(),
          eventName: 'PaymentSettled',
          txHash: randomRef(),
          logIndex: 0,
          blockNumber: 1n,
          blockTime: new Date(),
          ref: payment.ref,
          args: {},
        },
      });
      return db.unmatchedIncoming.create({
        data: {
          organizationId: orgId,
          paymentId: payment.id,
          chainEventId: event.id,
          ref: payment.ref,
          chainId: 31337,
          tokenAddress: payment.tokenAddress,
          fromAddress: randomAddress(),
          toAddress: payment.beneficiaryAddress,
          amountUnits: '1',
          txHash: event.txHash,
          logIndex: 0,
          reason: 'settlement_mismatch',
        },
      });
    };
    const [mineRow, theirs] = await Promise.all([make(a.orgId), make(b.orgId)]);
    const scoped = forOrg(db, a.orgId);
    expect((await scoped.unmatchedIncoming.findMany()).map((r) => r.id)).toEqual([mineRow.id]);
    expect(await scoped.unmatchedIncoming.findUnique({ where: { id: theirs.id } })).toBeNull();
  });

  it('requires an organization id', () => {
    expect(() => forOrg(db, '')).toThrow(TenantScopeError);
  });

  it('scopes nullable-org tables too: platform ledger accounts are invisible to an organization', async () => {
    const code = uid('platform:acct');
    await db.ledgerAccount.create({
      data: { organizationId: null, code, currency: 'QUSDC', normalSide: 'CREDIT' },
    });
    expect(await forOrg(db, a.orgId).ledgerAccount.findMany({ where: { code } })).toEqual([]);
    expect(await db.ledgerAccount.count({ where: { code } })).toBe(1);
  });

  it('memberships are scoped by organization', async () => {
    const user = await createUser(db);
    await db.membership.create({
      data: { organizationId: a.orgId, userId: user.id, role: 'OWNER' },
    });
    expect(await forOrg(db, a.orgId).membership.count({ where: { userId: user.id } })).toBe(1);
    expect(await forOrg(db, b.orgId).membership.count({ where: { userId: user.id } })).toBe(0);
  });
});
