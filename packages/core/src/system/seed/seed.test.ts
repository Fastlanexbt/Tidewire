import type { PrismaClient } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { createTestDb, uid } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ORG_ACCOUNT_CODES, accountBalance } from '../../ledger';
import { HARDHAT_ADDRESSES, assertSeedAllowed, seedDevData } from './seed';
import type { SeedSummary } from './seed';

let db: PrismaClient;
let seeded: SeedSummary;

beforeAll(async () => {
  db = createTestDb(); // the TEST database, never DATABASE_URL
  seeded = await seedDevData(db, { tag: `-${uid('seed')}` });
}, 120_000);
afterAll(async () => {
  await db.$disconnect();
});

describe('assertSeedAllowed', () => {
  it('refuses in production, allows otherwise', () => {
    expect(() => assertSeedAllowed({ NODE_ENV: 'production' })).toThrow(/Refusing to seed/);
    expect(() => assertSeedAllowed({ NODE_ENV: 'development' })).not.toThrow();
    expect(() => assertSeedAllowed({})).not.toThrow();
  });
});

describe('seedDevData (DATABASE_SCHEMA.md §5)', () => {
  it('creates the three users, with the right roles and memberships', async () => {
    const users = await db.user.findMany({ where: { id: { in: Object.values(seeded.users) } } });
    expect(users.map((u) => u.email.split('@')[0]?.replace(/-.*/, '')).sort()).toEqual([
      'admin',
      'finance',
      'owner',
    ]);
    expect(users.find((u) => u.id === seeded.users.admin)?.platformRole).toBe('PLATFORM_ADMIN');
    const memberships = await db.membership.findMany({
      where: { organizationId: seeded.organizationId },
    });
    expect(memberships.map((m) => m.role).sort()).toEqual(['FINANCE', 'OWNER']);
  });

  it('creates the receiving wallet (Hardhat #1), 3 customers, 5 recipients (#2 to #6)', async () => {
    const wallet = await db.wallet.findFirstOrThrow({
      where: { organizationId: seeded.organizationId },
    });
    expect(wallet).toMatchObject({
      address: HARDHAT_ADDRESSES.receiving,
      isReceiving: true,
      chainId: 31337,
    });
    expect(wallet.verifiedAt).not.toBeNull();
    expect(await db.customer.count({ where: { organizationId: seeded.organizationId } })).toBe(3);
    const recipients = await db.recipient.findMany({
      where: { organizationId: seeded.organizationId },
      orderBy: { createdAt: 'asc' },
    });
    expect(recipients.map((r) => r.walletAddress).sort()).toEqual(
      [...HARDHAT_ADDRESSES.recipients].sort(),
    );
  });

  it('creates 4 invoices in different statuses whose totals satisfy the DB invariant', async () => {
    const invoices = await db.invoice.findMany({
      where: { organizationId: seeded.organizationId },
      include: { lineItems: true },
    });
    expect(invoices.map((i) => i.status).sort()).toEqual(['DRAFT', 'OVERDUE', 'PAID', 'SENT']);
    for (const i of invoices) {
      expect(i.lineItems.length).toBeGreaterThan(0);
      const lines = i.lineItems.reduce((s, l) => s + decimalToBigInt(l.amountUnits), 0n);
      expect(lines, i.number).toBe(decimalToBigInt(i.subtotalUnits));
    }
    const numbers = invoices.map((i) => i.number).sort();
    expect(numbers).toEqual(['INV-0001', 'INV-0002', 'INV-0003', 'INV-0004']);
    expect(
      (await db.organization.findUniqueOrThrow({ where: { id: seeded.organizationId } }))
        .nextInvoiceNumber,
    ).toBe(5);
  });

  it('the PAID invoice was settled through the state machine: COMPLETED payment, ledger posted, cash-basis revenue = total', async () => {
    const payment = await db.payment.findUniqueOrThrow({ where: { id: seeded.paidPaymentId } });
    expect(payment.status).toBe('COMPLETED');
    const invoice = await db.invoice.findUniqueOrThrow({
      where: { id: payment.invoiceId as string },
    });
    expect(invoice).toMatchObject({ status: 'PAID' });
    expect(decimalToBigInt(invoice.paidUnits)).toBe(decimalToBigInt(invoice.totalUnits));
    const events = await db.paymentEvent.findMany({
      where: { paymentId: payment.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map((e) => e.toStatus)).toEqual([
      'AWAITING_FUNDING',
      'SETTLED_ON_CHAIN',
      'COMPLETED',
    ]);
    // Only the settled invoice produced revenue; the SENT, OVERDUE and DRAFT ones did not.
    expect((await accountBalance(db, 'org:revenue_collected', seeded.organizationId)).balance).toBe(
      decimalToBigInt(invoice.totalUnits),
    );
  });

  it('creates ledger accounts through the service, and 2 payment links (one single-use, one reusable)', async () => {
    expect(await db.ledgerAccount.count({ where: { organizationId: seeded.organizationId } })).toBe(
      ORG_ACCOUNT_CODES.length,
    );
    const links = await db.paymentLink.findMany({
      where: { organizationId: seeded.organizationId },
    });
    expect(links.map((l) => l.singleUse).sort()).toEqual([false, true]);
    expect(links.every((l) => l.status === 'ACTIVE')).toBe(true);
  });
});
