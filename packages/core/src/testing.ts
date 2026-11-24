import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '@tidewire/db';
import { bigIntToDecimal } from '@tidewire/db';
import { uid } from '@tidewire/db/testing';
import type { Actor, ChainPort, Clock, Ctx, JobQueue, JobSpec, Role } from './context';
import { noopLogger } from './context';
import { ensureOrgAccounts } from './ledger';
import { recordChainEvent } from './payments/chain-event';
import { createPayment } from './payments/state-machine-writes';
import type { CreatePaymentInput } from './payments/state-machine-writes';
import type { SettlementEvent } from './payments/types';

/** Test helpers (the `@tidewire/core/testing` entry point). Never imported by product code. */

export class FakeClock implements Clock {
  constructor(private current = new Date('2026-11-24T12:00:00.000Z')) {}
  now(): Date {
    return new Date(this.current.getTime());
  }
  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export class RecordingJobs implements JobQueue {
  readonly jobs: JobSpec[] = [];
  async enqueue(_db: unknown, job: JobSpec): Promise<void> {
    this.jobs.push(job);
  }
  named(name: string): JobSpec[] {
    return this.jobs.filter((j) => j.name === name);
  }
}

export const fakeChain: ChainPort = {
  getBlockNumber: async () => 0n,
  getTransactionReceipt: async () => null,
};

export interface TestCtx {
  ctx: Ctx;
  clock: FakeClock;
  jobs: RecordingJobs;
}

/** Builds a service context. Change the actor with `as(actor)` (the returned ctx shares clock and jobs). */
export function makeCtx(
  db: PrismaClient,
  actor: Actor,
  orgId?: string,
  shared?: { clock: FakeClock; jobs: RecordingJobs },
): TestCtx {
  const clock = shared?.clock ?? new FakeClock();
  const jobs = shared?.jobs ?? new RecordingJobs();
  return {
    ctx: { db, actor, orgId, clock, chain: fakeChain, logger: noopLogger, jobs },
    clock,
    jobs,
  };
}

export const as = (base: TestCtx, actor: Actor, orgId = base.ctx.orgId): Ctx => ({
  ...base.ctx,
  actor,
  orgId,
});

export const randomAddress = (): string => `0x${randomBytes(20).toString('hex')}`;
export const randomTxHash = (): string => `0x${randomBytes(32).toString('hex')}`;

export interface OrgFixture {
  orgId: string;
  userIds: Record<string, string>;
}

/** An organization with its ledger accounts and one member per requested role. */
export async function createOrgFixture(
  db: PrismaClient,
  opts: { members?: Record<string, Role>; approvalThreshold?: bigint } = {},
): Promise<OrgFixture> {
  const org = await db.organization.create({
    data: {
      name: 'Test Org',
      slug: uid('org'),
      approvalThresholdUnits:
        opts.approvalThreshold === undefined ? null : bigIntToDecimal(opts.approvalThreshold),
    },
  });
  await ensureOrgAccounts(db, org.id);
  const userIds: Record<string, string> = {};
  const members: Record<string, Role> = opts.members ?? { owner: 'OWNER' };
  for (const [label, role] of Object.entries(members)) {
    const id = uid(label);
    const user = await db.user.create({ data: { email: `${id}@tidewire.test`, name: id } });
    await db.membership.create({
      data: {
        organizationId: org.id,
        userId: user.id,
        role: role === 'GROUP_ADMIN' ? 'ADMIN' : role,
      },
    });
    userIds[label] = user.id;
  }
  return { orgId: org.id, userIds };
}

export async function createVerifiedWallet(
  db: PrismaClient,
  organizationId: string,
  address = randomAddress(),
  chainId = 31337,
) {
  return db.wallet.create({
    data: { organizationId, chainId, address, label: 'test wallet', verifiedAt: new Date() },
  });
}

/** A SENT invoice for `totalUnits` (one customer, no line items needed for settlement tests). */
export async function createInvoice(
  db: PrismaClient,
  organizationId: string,
  totalUnits: bigint,
  status: 'DRAFT' | 'SENT' | 'CANCELLED' = 'SENT',
) {
  const customer = await db.customer.create({ data: { organizationId, name: 'Test customer' } });
  return db.invoice.create({
    data: {
      organizationId,
      customerId: customer.id,
      publicId: uid('pub'),
      number: uid('INV'),
      status,
      issueDate: new Date('2026-11-01T00:00:00Z'),
      dueDate: new Date('2026-12-01T00:00:00Z'),
      subtotalUnits: bigIntToDecimal(totalUnits),
      totalUnits: bigIntToDecimal(totalUnits),
      createdById: 'test',
    },
  });
}

export async function createLink(
  db: PrismaClient,
  organizationId: string,
  amountUnits: bigint,
  opts: { singleUse?: boolean; invoiceId?: string } = {},
) {
  return db.paymentLink.create({
    data: {
      organizationId,
      slug: uid('lnk'),
      title: 'Test link',
      amountUnits: bigIntToDecimal(amountUnits),
      singleUse: opts.singleUse ?? true,
      invoiceId: opts.invoiceId,
      createdById: 'test',
    },
  });
}

/** Stores a decoded event as the indexer would (see recordChainEvent). */
export async function storeChainEvent(db: PrismaClient, e: SettlementEvent) {
  return (await recordChainEvent(db, e)).row;
}

const TOKEN = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const ROUTER = '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512';

/** A payment created through the real createPayment() (so it has its first PaymentEvent). */
export async function newPayment(
  base: TestCtx,
  org: string,
  overrides: Partial<CreatePaymentInput> = {},
) {
  const input: CreatePaymentInput = {
    organizationId: org,
    direction: 'IN',
    kind: 'INVOICE',
    initialStatus: 'AWAITING_FUNDING',
    chainId: 31337,
    tokenAddress: TOKEN,
    tokenSymbol: 'mQUSDC',
    tokenDecimals: 6,
    amountUnits: 1_250_500_000n,
    feeBps: 50,
    beneficiaryAddress: randomAddress(),
    ...overrides,
  };
  return createPayment(base.ctx, input);
}

/** The event a router would emit for `payment`, with optional overrides (default: an exact match). */
export function eventFor(
  payment: {
    ref: string;
    chainId: number;
    tokenAddress: string;
    beneficiaryAddress: string;
    kind: string;
    amountUnits: { toString(): string };
  },
  overrides: Partial<SettlementEvent> = {},
): SettlementEvent {
  const isIn = payment.kind === 'INVOICE' || payment.kind === 'PAYMENT_LINK';
  const amount = BigInt(payment.amountUnits.toString());
  return {
    chainId: payment.chainId,
    contract: ROUTER,
    eventName: isIn ? 'PaymentSettled' : 'PayoutSettled',
    txHash: randomTxHash(),
    logIndex: 0,
    blockNumber: 100n,
    blockTime: new Date('2026-11-24T12:00:05.000Z'),
    ref: payment.ref,
    from: randomAddress(),
    to: payment.beneficiaryAddress,
    token: payment.tokenAddress,
    amount,
    fee: isIn ? (amount * 50n) / 10_000n : 0n,
    ...overrides,
  };
}
