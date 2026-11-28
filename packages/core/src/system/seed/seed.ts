import { createHash } from 'node:crypto';
import type { Invoice, PrismaClient } from '@tidewire/db';
import { bigIntToDecimal } from '@tidewire/db';
import type { Ctx } from '../../context';
import { noopLogger, systemClock } from '../../context';
import { computeInvoiceTotals } from '../../invoices/totals';
import type { LineItemInput } from '../../invoices/totals';
import { ensureOrgAccounts } from '../../ledger';
import { parseAmount } from '../../money';
import { createPayment, transition } from '../../payments';
import type { SettlementEvent } from '../../payments';

/**
 * Local development data (DATABASE_SCHEMA.md §5). Dev only: `run.ts` refuses to run when NODE_ENV=production.
 *
 * Everything is created through the same services the app uses (ledger accounts through ensureOrgAccounts,
 * the PAID invoice through the payment state machine with a synthetic on-chain event), never raw inserts into
 * money tables. The wallet addresses are the PUBLIC Hardhat development accounts #1 to #6 (no private keys,
 * no mnemonic is stored anywhere in this repository).
 *
 * Credentials: when the caller passes `hashPassword` (Better Auth's own hasher, see run.ts) every seeded user gets
 * a credential Account with the dev password below, so they can sign in. The seed writes the hash directly, so it
 * is not subject to the password policy (the dev password is deliberately simple). Dev only.
 */

/** Dev-only password of every seeded user. The seed refuses to run in production. */
export const SEED_PASSWORD = 'Password123!';
export const SEED_EMAILS = ['owner', 'finance', 'admin', 'individual'] as const;

/**
 * An Individual: a personal organization with exactly one member and an @handle (ACCOUNT_TYPES.md §1).
 * Idempotent: an existing seeded Individual is returned as is.
 */
export async function ensureSeedIndividual(
  db: PrismaClient,
  tag = '',
): Promise<{ userId: string; orgId: string; handle: string }> {
  const email = `individual${tag}@tidewire.test`;
  const existing = await db.user.findUnique({
    where: { email },
    include: { memberships: true },
  });
  if (existing?.memberships[0] && existing.handle) {
    return {
      userId: existing.id,
      orgId: existing.memberships[0].organizationId,
      handle: existing.handle,
    };
  }
  // `demo_ind` for the real dev seed; a short hash of the tag when tests seed repeatedly (always unique, <= 20).
  const handle = tag
    ? `demo_${createHash('sha1').update(tag).digest('hex').slice(0, 12)}`
    : 'demo_ind';
  const user = await db.user.create({
    data: { email, name: 'Ivy Individual', emailVerified: true, handle, country: 'NG' },
  });
  const org = await db.organization.create({
    data: {
      name: 'Ivy Individual',
      slug: `ivy-individual${tag}`,
      accountType: 'INDIVIDUAL',
      country: 'NG',
    },
  });
  await ensureOrgAccounts(db, org.id);
  await db.membership.create({ data: { organizationId: org.id, userId: user.id, role: 'OWNER' } });
  return { userId: user.id, orgId: org.id, handle };
}

/**
 * Gives each seeded user a credential account if it does not have one. Idempotent, so running the seed again
 * on a database seeded before credentials existed tops it up.
 */
export async function ensureSeedCredentials(
  db: PrismaClient,
  hashPassword: (password: string) => Promise<string>,
  tag = '',
): Promise<number> {
  const users = await db.user.findMany({
    where: { email: { in: SEED_EMAILS.map((l) => `${l}${tag}@tidewire.test`) } },
    include: { accounts: { where: { providerId: 'credential' }, select: { id: true } } },
  });
  const missing = users.filter((u) => u.accounts.length === 0);
  if (missing.length === 0) return 0;
  const password = await hashPassword(SEED_PASSWORD);
  await db.account.createMany({
    data: missing.map((u) => ({
      userId: u.id,
      accountId: u.id,
      providerId: 'credential',
      password,
    })),
  });
  return missing.length;
}

export const CHAIN_ID = 31337;
/** MockUSDC and TidewireRouter as deployed first on a fresh local Hardhat chain by the deployer (account #0). */
export const SEED_TOKEN = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
export const SEED_ROUTER = '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512';

/** Hardhat development accounts #1 … #6 (public, well known). */
export const HARDHAT_ADDRESSES = {
  receiving: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', // #1: Acme Studio's receiving wallet
  recipients: [
    '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC', // #2
    '0x90F79bf6EB2c4f870365E785982E1f101E93b906', // #3
    '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65', // #4
    '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc', // #5
    '0x976EA74026E726554dB657fA54763abd0C3a0aa9', // #6
  ],
} as const;

/** The same payer wallet pays the seeded PAID invoice (Hardhat account #7). */
const SEED_PAYER = '0x14dC79964da2C08b23698B3D3cc7Ca32193d9955';

/**
 * Throws unless seeding is allowed in this environment. The seed creates demo users with a PUBLISHED password, so it must
 * never reach a production database, whichever way that database is named or configured: production mode, Vercel, QIE
 * Mainnet, a public https address, or a database whose name says "prod". Only variable names are ever mentioned.
 */
export function assertSeedAllowed(env: Record<string, string | undefined>): void {
  const refuse = (why: string): never => {
    throw new Error(`Refusing to seed: ${why}. The seed is for local development only.`);
  };
  if (env.NODE_ENV === 'production') refuse('NODE_ENV=production');
  if (env.VERCEL) refuse('this is running on Vercel');
  if (env.CHAIN_ID === '1990' || env.NEXT_PUBLIC_CHAIN_ID === '1990') {
    refuse('CHAIN_ID is 1990 (QIE Mainnet)');
  }
  // Parse first, decide after: the refusal must never be thrown inside a try block that swallows errors.
  const parse = (value: string | undefined): URL | null => {
    try {
      return value ? new URL(value) : null;
    } catch {
      return null; // an unparsable value is the environment check's problem, not the seed's
    }
  };
  const app = parse(env.APP_URL);
  if (app && app.protocol === 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(app.hostname)) {
    refuse('APP_URL is a public https address');
  }
  const database = parse(env.DATABASE_URL);
  if (database && /prod/i.test(database.pathname)) {
    refuse('DATABASE_URL names a production database');
  }
}

export interface SeedOptions {
  /** Appended to the organization slug and the user emails, so tests can seed repeatedly without colliding. */
  tag?: string;
  /** "Today" for invoice dates (default: now). */
  now?: Date;
  /** Better Auth's password hasher. Without it the users are created without credentials. */
  hashPassword?: (password: string) => Promise<string>;
}

export interface SeedSummary {
  organizationId: string;
  users: { owner: string; finance: string; admin: string };
  /** An Individual with a personal organization and an @handle (to try the Individual → /home route). */
  individual: { userId: string; orgId: string; handle: string };
  customers: number;
  recipients: number;
  invoices: Record<'draft' | 'sent' | 'overdue' | 'paid', Invoice>;
  paymentLinks: number;
  paidPaymentId: string;
}

const DAY = 86_400_000;

function seedCtx(db: PrismaClient, orgId: string, actor: Ctx['actor']): Ctx {
  return {
    db,
    actor,
    orgId,
    clock: systemClock,
    chain: { getBlockNumber: async () => 0n, getTransactionReceipt: async () => null },
    logger: noopLogger,
    jobs: { enqueue: async () => undefined }, // no worker locally: the outbox is exercised in M6
  };
}

const randomHex = (bytes: number): string =>
  `0x${Array.from({ length: bytes }, () =>
    Math.floor(Math.random() * 256)
      .toString(16)
      .padStart(2, '0'),
  ).join('')}`;

export async function seedDevData(db: PrismaClient, opts: SeedOptions = {}): Promise<SeedSummary> {
  const tag = opts.tag ?? '';
  const now = opts.now ?? new Date();
  const email = (local: string) => `${local}${tag}@tidewire.test`;

  // ── users and the organization ────────────────────────────────────────────────────────────────
  const [owner, finance, admin] = await Promise.all([
    db.user.create({ data: { email: email('owner'), name: 'Olivia Owner', emailVerified: true } }),
    db.user.create({
      data: { email: email('finance'), name: 'Felix Finance', emailVerified: true },
    }),
    db.user.create({
      data: {
        email: email('admin'),
        name: 'Ada Admin',
        emailVerified: true,
        platformRole: 'PLATFORM_ADMIN',
      },
    }),
  ]);
  const org = await db.organization.create({
    data: {
      name: 'Acme Studio',
      slug: `acme-studio${tag}`,
      country: 'US',
      invoicePrefix: 'INV',
      approvalThresholdUnits: bigIntToDecimal(parseAmount('500')),
    },
  });
  await ensureOrgAccounts(db, org.id); // ledger accounts through the service
  await db.membership.createMany({
    data: [
      { organizationId: org.id, userId: owner.id, role: 'OWNER' },
      { organizationId: org.id, userId: finance.id, role: 'FINANCE' },
    ],
  });
  // Linked by the owner, so importing the PUBLIC Hardhat #1 dev key into MetaMask lets you try
  // "Continue with QIE Wallet" locally as the owner. (Never a real key; the seed refuses production.)
  await db.wallet.create({
    data: {
      organizationId: org.id,
      chainId: CHAIN_ID,
      address: HARDHAT_ADDRESSES.receiving,
      label: 'Receiving wallet (Hardhat #1)',
      isReceiving: true,
      verifiedAt: now,
      linkedByUserId: owner.id,
    },
  });

  const individualSeed = await ensureSeedIndividual(db, tag);
  if (opts.hashPassword) await ensureSeedCredentials(db, opts.hashPassword, tag);

  // ── counterparties ────────────────────────────────────────────────────────────────────────────
  await db.customer.createMany({
    data: [
      {
        organizationId: org.id,
        type: 'BUSINESS',
        name: 'Northwind Traders',
        email: 'ap@northwind.example',
        country: 'US',
      },
      {
        organizationId: org.id,
        type: 'BUSINESS',
        name: 'Lagos Logistics Ltd',
        email: 'accounts@lagoslogistics.example',
        country: 'NG',
      },
      {
        organizationId: org.id,
        type: 'INDIVIDUAL',
        name: 'Amina Hassan',
        email: 'amina@example.com',
        country: 'KE',
      },
    ],
  });
  const customers = await db.customer.findMany({
    where: { organizationId: org.id },
    orderBy: { name: 'asc' },
  });
  const customerByName = (name: string) => {
    const c = customers.find((x) => x.name === name);
    if (!c) throw new Error(`seed customer ${name} missing`);
    return c;
  };
  const recipientRows = [
    { type: 'INDIVIDUAL', name: 'Chidi Okafor', country: 'NG' },
    { type: 'INDIVIDUAL', name: 'Wanjiru Kamau', country: 'KE' },
    { type: 'BUSINESS', name: 'Accra Design Collective', country: 'GH' },
    { type: 'INDIVIDUAL', name: 'Sipho Dlamini', country: 'ZA' },
    { type: 'BUSINESS', name: 'Kigali Dev Shop', country: 'RW' },
  ] as const;
  await db.recipient.createMany({
    data: recipientRows.map((r, i) => ({
      organizationId: org.id,
      type: r.type,
      name: r.name,
      country: r.country,
      chainId: CHAIN_ID,
      walletAddress: HARDHAT_ADDRESSES.recipients[i] as string,
    })),
  });

  // ── invoices: DRAFT, SENT, OVERDUE, PAID ─────────────────────────────────────────────────────
  let number = 0;
  async function makeInvoice(
    status: 'DRAFT' | 'SENT' | 'OVERDUE' | 'PAID',
    customerName: string,
    lines: { description: string; quantityMilli: number; unitPrice: string }[],
    dates: { issued: number; due: number },
    extra: { discount?: string; taxBps?: number } = {},
  ): Promise<Invoice> {
    number += 1;
    const inputs: (LineItemInput & { description: string })[] = lines.map((l) => ({
      description: l.description,
      quantityMilli: l.quantityMilli,
      unitPriceUnits: parseAmount(l.unitPrice),
    }));
    const totals = computeInvoiceTotals({
      lines: inputs,
      discountUnits: extra.discount ? parseAmount(extra.discount) : 0n,
      taxBps: extra.taxBps ?? 0,
    });
    const sent = status !== 'DRAFT';
    return db.invoice.create({
      data: {
        organizationId: org.id,
        customerId: customerByName(customerName).id,
        publicId: randomHex(11).slice(2),
        number: `INV-${String(number).padStart(4, '0')}`,
        status,
        issueDate: new Date(now.getTime() + dates.issued * DAY),
        dueDate: new Date(now.getTime() + dates.due * DAY),
        subtotalUnits: bigIntToDecimal(totals.subtotalUnits),
        discountUnits: bigIntToDecimal(totals.discountUnits),
        taxBps: extra.taxBps ?? 0,
        taxUnits: bigIntToDecimal(totals.taxUnits),
        totalUnits: bigIntToDecimal(totals.totalUnits),
        sentAt: sent ? new Date(now.getTime() + dates.issued * DAY) : null,
        createdById: owner.id,
        lineItems: {
          create: inputs.map((l, position) => ({
            position,
            description: l.description,
            quantityMilli: l.quantityMilli,
            unitPriceUnits: bigIntToDecimal(l.unitPriceUnits),
            amountUnits: bigIntToDecimal(totals.lineAmounts[position] as bigint),
          })),
        },
      },
    });
  }

  const draft = await makeInvoice(
    'DRAFT',
    'Amina Hassan',
    [{ description: 'Brand workshop (half day)', quantityMilli: 1000, unitPrice: '300.00' }],
    { issued: 0, due: 14 },
  );
  const sent = await makeInvoice(
    'SENT',
    'Northwind Traders',
    [
      { description: 'Website redesign, design phase', quantityMilli: 1000, unitPrice: '2400.00' },
      { description: 'Consulting (hours)', quantityMilli: 7500, unitPrice: '120.00' },
    ],
    { issued: -3, due: 11 },
    { taxBps: 750 },
  );
  const overdue = await makeInvoice(
    'OVERDUE',
    'Lagos Logistics Ltd',
    [{ description: 'Dashboard prototype', quantityMilli: 1000, unitPrice: '1850.50' }],
    { issued: -40, due: -10 },
    { discount: '50.50' },
  );
  const toPay = await makeInvoice(
    'SENT',
    'Northwind Traders',
    [{ description: 'Logo and identity pack', quantityMilli: 1000, unitPrice: '1250.50' }],
    { issued: -20, due: -6 },
  );

  // The PAID invoice goes through the real state machine: a public payer intent, then a synthetic
  // on-chain event applied by the indexer actor, which posts the ledger and marks the invoice PAID.
  const total = BigInt(toPay.totalUnits.toString());
  const payerCtx = seedCtx(db, org.id, { kind: 'public' });
  const intent = await createPayment(payerCtx, {
    organizationId: org.id,
    direction: 'IN',
    kind: 'INVOICE',
    initialStatus: 'AWAITING_FUNDING',
    chainId: CHAIN_ID,
    tokenAddress: SEED_TOKEN,
    tokenSymbol: 'mQUSDC',
    tokenDecimals: 6,
    amountUnits: total,
    feeBps: 50,
    beneficiaryAddress: HARDHAT_ADDRESSES.receiving,
    invoiceId: toPay.id,
    description: `Invoice ${toPay.number}`,
  });
  const paidAt = new Date(now.getTime() - 5 * DAY);
  const event: SettlementEvent = {
    chainId: CHAIN_ID,
    contract: SEED_ROUTER,
    eventName: 'PaymentSettled',
    txHash: randomHex(32),
    logIndex: 0,
    blockNumber: 12n,
    blockTime: paidAt,
    ref: intent.ref,
    from: SEED_PAYER,
    to: HARDHAT_ADDRESSES.receiving,
    token: SEED_TOKEN,
    amount: total,
    fee: (total * 50n) / 10_000n,
  };
  await transition(seedCtx(db, org.id, { kind: 'indexer' }), intent.id, 'chainSettled', { event });
  const paid = await db.invoice.findUniqueOrThrow({ where: { id: toPay.id } });

  await db.organization.update({ where: { id: org.id }, data: { nextInvoiceNumber: number + 1 } });

  // ── payment links ─────────────────────────────────────────────────────────────────────────────
  await db.paymentLink.createMany({
    data: [
      {
        organizationId: org.id,
        slug: randomHex(5).slice(2),
        title: 'Design consultation (1 hour)',
        description: 'One-off paid session',
        amountUnits: bigIntToDecimal(parseAmount('150')),
        singleUse: true,
        createdById: owner.id,
      },
      {
        organizationId: org.id,
        slug: randomHex(5).slice(2),
        title: 'Support our open-source work',
        description: 'Reusable, any number of payers',
        amountUnits: bigIntToDecimal(parseAmount('25')),
        singleUse: false,
        createdById: owner.id,
      },
    ],
  });

  return {
    organizationId: org.id,
    users: { owner: owner.id, finance: finance.id, admin: admin.id },
    individual: individualSeed,
    customers: customers.length,
    recipients: recipientRows.length,
    invoices: { draft, sent, overdue, paid },
    paymentLinks: 2,
    paidPaymentId: intent.id,
  };
}
