import type { PrismaClient } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { createTestDb, uid } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ORG_ACCOUNT_CODES, accountBalance } from '../../ledger';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import {
  HARDHAT_ADDRESSES,
  SEED_PASSWORD,
  assertSeedAllowed,
  ensureSeedCredentials,
  ensureSeedIndividual,
  seedDevData,
} from './seed';
import type { SeedSummary } from './seed';

let db: PrismaClient;
let seeded: SeedSummary;
const tag = `-${uid('seed')}`;

beforeAll(async () => {
  db = createTestDb(); // the TEST database, never DATABASE_URL
  seeded = await seedDevData(db, { tag, hashPassword });
}, 120_000);

describe('seeded sign-in credentials (Better Auth hashes)', () => {
  it('every seeded user has a credential account whose hash verifies the dev password', async () => {
    const users = await db.user.findMany({
      where: { email: { endsWith: `${tag}@tidewire.test` } },
      include: { accounts: true },
    });
    expect(users.map((u) => u.email.split('@')[0]?.replace(tag, '')).sort()).toEqual([
      'admin',
      'finance',
      'individual',
      'owner',
    ]);
    for (const u of users) {
      const credential = u.accounts.find((a) => a.providerId === 'credential');
      expect(credential, u.email).toBeDefined();
      expect(
        await verifyPassword({ hash: credential?.password as string, password: SEED_PASSWORD }),
      ).toBe(true);
      expect(
        await verifyPassword({ hash: credential?.password as string, password: 'wrong-password' }),
      ).toBe(false);
      expect(credential?.password).not.toContain(SEED_PASSWORD); // stored hashed, never plain
    }
  });

  it('topping up is idempotent: a second call creates nothing', async () => {
    expect(await ensureSeedCredentials(db, hashPassword, tag)).toBe(0);
    const again = await ensureSeedIndividual(db, tag);
    expect(again).toEqual(seeded.individual);
  });

  it('tops up a user seeded before credentials existed', async () => {
    const owner = await db.user.findUniqueOrThrow({
      where: { email: `owner${tag}@tidewire.test` },
    });
    await db.account.deleteMany({ where: { userId: owner.id } });
    expect(await ensureSeedCredentials(db, hashPassword, tag)).toBe(1);
    expect((await db.account.findFirstOrThrow({ where: { userId: owner.id } })).providerId).toBe(
      'credential',
    );
  });

  it('the Individual has a personal organization with one member, an @handle, and the owner linked the Hardhat wallet', async () => {
    const org = await db.organization.findUniqueOrThrow({ where: { id: seeded.individual.orgId } });
    expect(org.accountType).toBe('INDIVIDUAL');
    expect(await db.membership.count({ where: { organizationId: org.id } })).toBe(1);
    expect(
      (await db.user.findUniqueOrThrow({ where: { id: seeded.individual.userId } })).handle,
    ).toBe(seeded.individual.handle);
    const wallet = await db.wallet.findFirstOrThrow({
      where: { organizationId: seeded.organizationId },
    });
    expect(wallet.linkedByUserId).toBe(seeded.users.owner);
  });
});
afterAll(async () => {
  await db.$disconnect();
});

describe('assertSeedAllowed', () => {
  it('refuses in production, allows otherwise', () => {
    expect(() => assertSeedAllowed({ NODE_ENV: 'production' })).toThrow(/Refusing to seed/);
    expect(() => assertSeedAllowed({ NODE_ENV: 'development' })).not.toThrow();
    expect(() => assertSeedAllowed({})).not.toThrow();
    // Every other way production can be configured is refused too, without needing NODE_ENV.
    for (const env of [
      { VERCEL: '1' },
      { CHAIN_ID: '1990' },
      { NEXT_PUBLIC_CHAIN_ID: '1990' },
      { APP_URL: 'https://app.example.test' },
      { DATABASE_URL: 'postgresql://u:p@host.example.test/tidewire_prod' },
      { DATABASE_URL: 'postgresql://u:p@host.example.test/production?sslmode=require' },
    ]) {
      expect(() => assertSeedAllowed(env), JSON.stringify(Object.keys(env))).toThrow(
        /Refusing to seed/,
      );
    }
    // The local and hosted DEV setups still work.
    expect(() =>
      assertSeedAllowed({
        NODE_ENV: 'development',
        APP_URL: 'http://localhost:3000',
        CHAIN_ID: '31337',
        DATABASE_URL: 'postgresql://u:p@ep-x.neon.example.test/tidewire_dev',
      }),
    ).not.toThrow();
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
