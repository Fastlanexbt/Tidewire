import type { PrismaClient } from '@tidewire/db';
import { createTestDb } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ConflictError,
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  ValidationError,
} from '../errors';
import { archiveRecipient, createRecipient } from '../recipients/service';
import { createRecipientBody } from '../recipients/schemas';
import {
  createOrgFixture,
  createVerifiedWallet,
  eventFor,
  makeCtx,
  randomAddress,
  randomTxHash,
} from '../testing';
import type { OrgFixture } from '../testing';
import { createPayoutBody, listPaymentsQuery, quotePayoutBody } from './payout-schemas';
import {
  cancelPayout,
  createPayout,
  getPayment,
  listPayments,
  quotePayout,
  reportPayoutTx,
} from './payouts';
import type { PayoutConfig } from './payouts';
import { applyChainEvent } from './apply-event';
import { transition } from './state-machine';

const CONFIG: PayoutConfig = {
  chainId: 31337,
  router: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512',
  token: { address: '0x5FbDB2315678afecb367f032d93F642f64180aa3', symbol: 'mQUSDC', decimals: 6 },
  payoutFeeBps: 25,
  collectionFeeBps: 50,
};

let db: PrismaClient;
let a: OrgFixture;
let b: OrgFixture;
beforeAll(async () => {
  db = createTestDb();
  [a, b] = await Promise.all([
    createOrgFixture(db, { members: { owner: 'OWNER', viewer: 'VIEWER' } }),
    createOrgFixture(db),
  ]);
  await Promise.all([createVerifiedWallet(db, a.orgId), createVerifiedWallet(db, b.orgId)]);
});
afterAll(async () => {
  await db.$disconnect();
});

const as = (org: OrgFixture, who: string, role: 'OWNER' | 'VIEWER' = 'OWNER') =>
  makeCtx(
    db,
    { kind: 'user', userId: org.userIds[who] ?? '', role, emailVerified: true },
    org.orgId,
  ).ctx;
const owner = () => as(a, 'owner');
const newRecipient = (ctx = owner()) =>
  createRecipient(
    ctx,
    31337,
    createRecipientBody.parse({
      type: 'BUSINESS',
      name: 'Lagos Design Co',
      walletAddress: randomAddress(),
    }),
  );
const payoutBody = (recipientId: string, amount = '10.00', over: object = {}) =>
  createPayoutBody.parse({ recipientId, amount, ...over });

describe('amount parsing', () => {
  it('accepts decimal strings and turns them into base units', () => {
    expect(payoutBody('r', '10.00').amount).toBe(10_000_000n);
    expect(payoutBody('r', '1,250.5').amount).toBe(1_250_500_000n);
    expect(payoutBody('r', '0.000001').amount).toBe(1n);
  });
  it('rejects zero, negatives, exponents, too many decimals and absurd lengths', () => {
    for (const bad of ['0', '0.00', '-5', '1e3', '1.1234567', '', 'abc', '9'.repeat(41)]) {
      expect(() => payoutBody('r', bad), bad).toThrow();
    }
  });
  it('refuses unknown fields (no mass assignment)', () => {
    expect(() =>
      createPayoutBody.parse({ recipientId: 'r', amount: '1', status: 'COMPLETED' }),
    ).toThrow();
    expect(() => quotePayoutBody.parse({ recipientId: 'r', amount: '1', feeBps: 0 })).toThrow();
  });
});

describe('quote', () => {
  it('computes the fee exactly as the contract does (floor) and charges it on top', async () => {
    const r = await newRecipient();
    const q = await quotePayout(
      owner(),
      quotePayoutBody.parse({ recipientId: r.id, amount: '10.00' }),
      CONFIG,
    );
    // 25 bps of 10_000_000 = 25_000
    expect(q).toMatchObject({
      amountUnits: 10_000_000n,
      feeUnits: 25_000n,
      senderPaysUnits: 10_025_000n,
      feeBps: 25,
      recipient: { id: r.id, walletAddress: r.walletAddress },
    });
    const dust = await quotePayout(
      owner(),
      quotePayoutBody.parse({ recipientId: r.id, amount: '0.000001' }),
      CONFIG,
    );
    expect(dust.feeUnits).toBe(0n); // rounds down
  });

  it("refuses an archived recipient, another organization's recipient and a viewer", async () => {
    const r = await newRecipient();
    const body = quotePayoutBody.parse({ recipientId: r.id, amount: '1' });
    await expect(quotePayout(as(b, 'owner'), body, CONFIG)).rejects.toThrow(NotFoundError);
    await expect(quotePayout(as(a, 'viewer', 'VIEWER'), body, CONFIG)).rejects.toThrow(
      ForbiddenError,
    );
    await archiveRecipient(owner(), r.id);
    await expect(quotePayout(owner(), body, CONFIG)).rejects.toThrow(/archived/);
  });
});

describe('create', () => {
  it('creates an AWAITING_FUNDING payout with a fresh ref, the quoted fee, an expiry and its events', async () => {
    const r = await newRecipient();
    const { ctx, clock } = makeCtx(
      db,
      { kind: 'user', userId: a.userIds.owner ?? '', role: 'OWNER', emailVerified: true },
      a.orgId,
    );
    const { payment, tx } = await createPayout(
      ctx,
      payoutBody(r.id, '10.00', { description: 'November retainer' }),
      CONFIG,
    );
    expect(payment).toMatchObject({
      organizationId: a.orgId,
      direction: 'OUT',
      kind: 'PAYOUT',
      status: 'AWAITING_FUNDING',
      recipientId: r.id,
      beneficiaryAddress: r.walletAddress,
      description: 'November retainer',
      feeBpsQuoted: 25,
      tokenSymbol: 'mQUSDC',
      txHash: null,
      recipient: { id: r.id, name: 'Lagos Design Co' },
    });
    expect(payment.ref).toMatch(/^0x[0-9a-f]{64}$/);
    expect(payment.expiresAt!.getTime()).toBe(clock.now().getTime() + 24 * 3_600_000);
    expect(tx).toEqual({
      ref: payment.ref,
      chainId: 31337,
      router: CONFIG.router,
      token: CONFIG.token.address,
      recipient: r.walletAddress,
      amountUnits: 10_000_000n,
      feeUnits: 25_000n,
      senderPaysUnits: 10_025_000n,
    });
    const events = await db.paymentEvent.findMany({
      where: { paymentId: payment.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(events.map((e) => e.toStatus)).toEqual(['DRAFT', 'AWAITING_FUNDING']);
    expect(await db.auditLog.count({ where: { targetId: payment.id } })).toBeGreaterThanOrEqual(2);
  });

  it('every payout has its own ref', async () => {
    const r = await newRecipient();
    const [one, two] = await Promise.all([
      createPayout(owner(), payoutBody(r.id), CONFIG),
      createPayout(owner(), payoutBody(r.id), CONFIG),
    ]);
    expect(one.payment.ref).not.toBe(two.payment.ref);
  });

  it('needs a linked, verified wallet, a live recipient, and the right to pay', async () => {
    const bare = await createOrgFixture(db);
    const r2 = await createRecipient(
      as(bare, 'owner'),
      31337,
      createRecipientBody.parse({
        type: 'INDIVIDUAL',
        name: 'X Y',
        walletAddress: randomAddress(),
      }),
    );
    await expect(createPayout(as(bare, 'owner'), payoutBody(r2.id), CONFIG)).rejects.toThrow(
      /Connect a wallet/,
    );

    const r = await newRecipient();
    await expect(createPayout(as(a, 'viewer', 'VIEWER'), payoutBody(r.id), CONFIG)).rejects.toThrow(
      ForbiddenError,
    );
    await expect(createPayout(as(b, 'owner'), payoutBody(r.id), CONFIG)).rejects.toThrow(
      NotFoundError,
    );
    await archiveRecipient(owner(), r.id);
    await expect(createPayout(owner(), payoutBody(r.id), CONFIG)).rejects.toThrow(ValidationError);
  });

  it('refuses an unverified email (no payment objects before verification)', async () => {
    const r = await newRecipient();
    const ctx = {
      ...owner(),
      actor: {
        kind: 'user' as const,
        userId: a.userIds.owner ?? '',
        role: 'OWNER' as const,
        emailVerified: false,
      },
    };
    await expect(createPayout(ctx, payoutBody(r.id), CONFIG)).rejects.toThrow();
  });
});

describe('report the transaction, cancel', () => {
  it('reportTx moves AWAITING_FUNDING to SETTLING and records the hash; it never completes a payment', async () => {
    const r = await newRecipient();
    const { payment } = await createPayout(owner(), payoutBody(r.id), CONFIG);
    const hash = randomTxHash();
    const settling = await reportPayoutTx(owner(), payment.id, hash);
    expect(settling).toMatchObject({ status: 'SETTLING', txHash: hash });
    expect(settling.submittedAt).not.toBeNull();
    // A second report cannot overwrite the first.
    await expect(reportPayoutTx(owner(), payment.id, randomTxHash())).rejects.toThrow(
      InvalidTransitionError,
    );
    // The user cannot complete it by any trigger.
    await expect(transition(owner(), payment.id, 'chainSettled')).rejects.toThrow(
      InvalidTransitionError,
    );
  });

  it('rejects a malformed hash and a hash already used by another payment', async () => {
    const r = await newRecipient();
    const one = (await createPayout(owner(), payoutBody(r.id), CONFIG)).payment;
    const two = (await createPayout(owner(), payoutBody(r.id), CONFIG)).payment;
    await expect(reportPayoutTx(owner(), one.id, '0x1234')).rejects.toThrow(InvalidTransitionError);
    const hash = randomTxHash();
    await reportPayoutTx(owner(), one.id, hash);
    await expect(
      reportPayoutTx(owner(), two.id, hash.toUpperCase().replace('0X', '0x')),
    ).rejects.toThrow(ConflictError);
  });

  it("cannot report or cancel another organization's payment (404), and a viewer cannot at all", async () => {
    const r = await newRecipient();
    const { payment } = await createPayout(owner(), payoutBody(r.id), CONFIG);
    await expect(reportPayoutTx(as(b, 'owner'), payment.id, randomTxHash())).rejects.toThrow(
      NotFoundError,
    );
    await expect(cancelPayout(as(b, 'owner'), payment.id)).rejects.toThrow(NotFoundError);
    await expect(cancelPayout(as(a, 'viewer', 'VIEWER'), payment.id)).rejects.toThrow(
      ForbiddenError,
    );
  });

  it('cancel works before signing, not after the transaction was reported', async () => {
    const r = await newRecipient();
    const { payment } = await createPayout(owner(), payoutBody(r.id), CONFIG);
    expect((await cancelPayout(owner(), payment.id)).status).toBe('CANCELLED');
    await expect(cancelPayout(owner(), payment.id)).rejects.toThrow(InvalidTransitionError);

    const sent = (await createPayout(owner(), payoutBody(r.id), CONFIG)).payment;
    await reportPayoutTx(owner(), sent.id, randomTxHash());
    await expect(cancelPayout(owner(), sent.id)).rejects.toThrow(InvalidTransitionError);
  });
});

describe('the indexer can be faster than the browser', () => {
  it('reporting the transaction of a payout the indexer already completed is a harmless no-op; another hash is refused', async () => {
    const r = await newRecipient();
    const { payment } = await createPayout(owner(), payoutBody(r.id), CONFIG);
    const full = await db.payment.findUniqueOrThrow({ where: { id: payment.id } });
    const wallet = await db.wallet.findFirstOrThrow({ where: { organizationId: a.orgId } });
    const hash = randomTxHash();
    await applyChainEvent(
      makeCtx(db, { kind: 'indexer' }).ctx,
      eventFor(full, { from: wallet.address, txHash: hash }),
    );
    expect((await db.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe(
      'COMPLETED',
    );

    const again = await reportPayoutTx(owner(), payment.id, hash.toUpperCase().replace('0X', '0x'));
    expect(again).toMatchObject({ status: 'COMPLETED', txHash: hash });
    await expect(reportPayoutTx(owner(), payment.id, randomTxHash())).rejects.toThrow(
      InvalidTransitionError,
    );
  });
});

describe('list and read', () => {
  it('lists newest first with the recipient, filters by status, searches, and pages', async () => {
    const org = await createOrgFixture(db);
    await createVerifiedWallet(db, org.orgId);
    const ctx = as(org, 'owner');
    const alice = await createRecipient(
      ctx,
      31337,
      createRecipientBody.parse({
        type: 'INDIVIDUAL',
        name: 'Alice Mbeki',
        walletAddress: randomAddress(),
      }),
    );
    const first = (
      await createPayout(ctx, payoutBody(alice.id, '1.00', { description: 'invoice 7' }), CONFIG)
    ).payment;
    const second = (await createPayout(ctx, payoutBody(alice.id, '2.00'), CONFIG)).payment;
    await reportPayoutTx(ctx, second.id, randomTxHash());

    const all = await listPayments(ctx, listPaymentsQuery.parse({}));
    expect(all.data.map((p) => p.id)).toEqual([second.id, first.id]);
    expect(all.data[0]!.recipient).toEqual({ id: alice.id, name: 'Alice Mbeki' });

    expect(
      (await listPayments(ctx, listPaymentsQuery.parse({ status: 'SETTLING' }))).data.map(
        (p) => p.id,
      ),
    ).toEqual([second.id]);
    expect((await listPayments(ctx, listPaymentsQuery.parse({ q: 'alice' }))).data).toHaveLength(2);
    expect(
      (await listPayments(ctx, listPaymentsQuery.parse({ q: 'invoice 7' }))).data.map((p) => p.id),
    ).toEqual([first.id]);
    expect(
      (await listPayments(ctx, listPaymentsQuery.parse({ direction: 'IN' }))).data,
    ).toHaveLength(0);
    await expect(listPayments(ctx, listPaymentsQuery.parse({ status: 'BOGUS' }))).rejects.toThrow(
      ValidationError,
    );

    const page1 = await listPayments(ctx, listPaymentsQuery.parse({ limit: 1 }));
    expect(page1.data).toHaveLength(1);
    const page2 = await listPayments(
      ctx,
      listPaymentsQuery.parse({ limit: 1, cursor: page1.nextCursor! }),
    );
    expect(page2.data.map((p) => p.id)).toEqual([first.id]);
    expect(page2.nextCursor).toBeNull();
  });

  it('getPayment returns the events in order, and another organization gets 404', async () => {
    const r = await newRecipient();
    const { payment } = await createPayout(owner(), payoutBody(r.id), CONFIG);
    await reportPayoutTx(owner(), payment.id, randomTxHash());
    const detail = await getPayment(owner(), payment.id);
    expect(detail.events.map((e) => e.toStatus)).toEqual(['DRAFT', 'AWAITING_FUNDING', 'SETTLING']);
    expect(detail.recipient?.name).toBe('Lagos Design Co');
    await expect(getPayment(as(b, 'owner'), payment.id)).rejects.toThrow(NotFoundError);
    // Another organization's list never contains it.
    expect(
      (await listPayments(as(b, 'owner'), listPaymentsQuery.parse({}))).data.some(
        (p) => p.id === payment.id,
      ),
    ).toBe(false);
  });
});
