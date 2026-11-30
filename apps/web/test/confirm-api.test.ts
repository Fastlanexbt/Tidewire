import { confirmBatchFromChain, confirmPaymentFromChain } from '@tidewire/core/sync';
import type { IndexerChain, RawRouterLog, SyncDeps } from '@tidewire/core/sync';
import {
  createInvoice,
  createVerifiedWallet,
  eventFor,
  makeCtx,
  newPayment,
  randomAddress,
  randomTxHash,
} from '@tidewire/core/testing';
import { transition } from '@tidewire/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST as confirmBatch } from '@/app/api/v1/batches/[id]/confirm/route';
import { POST as confirmPayment } from '@/app/api/v1/payments/[id]/confirm/route';
import { POST as createPayment } from '@/app/api/v1/payments/route';
import { POST as submitted } from '@/app/api/v1/payments/[id]/submitted/route';
import { POST as createRecipient } from '@/app/api/v1/recipients/route';
import { POST as confirmPublic } from '@/app/api/v1/public/payments/[paymentId]/confirm/route';
import { registerAndSignIn } from './actors';
import type { Person } from './actors';
import { call, closeHarness, createHarness, TEST_PAYOUT_CONFIG, uuid } from './harness';
import type { Harness } from './harness';

/**
 * The fast-confirm endpoints through the REAL handlers on the test database with a fake chain: who may ask, what each answer
 * says (pending, n of 3, applied), that nothing completes before 3 confirmations, that a revert fails the payment with its
 * reason, and that asking twice (or after the indexer) never counts a payment twice.
 */

const BLOCK = 900n;
const chainState = {
  head: BLOCK,
  receipt: 'none' as 'none' | 'success' | 'reverted',
  logs: [] as RawRouterLog[],
};

let h: Harness;
let owner: Person;
let wallet: string;
beforeAll(async () => {
  h = createHarness();
  const syncDeps = (): SyncDeps => {
    const chain: IndexerChain = {
      getBlockNumber: async () => chainState.head,
      getRouterLogs: async () => chainState.logs,
      getBlockTime: async () => new Date('2026-11-29T12:00:00.000Z'),
    };
    return {
      db: h.db,
      chainId: 31337,
      routers: [{ address: TEST_PAYOUT_CONFIG.router, startBlock: 1n }],
      chain,
      chainPort: {
        getBlockNumber: async () => chainState.head,
        getTransactionReceipt: async () =>
          chainState.receipt === 'none' ? null : { status: chainState.receipt, blockNumber: BLOCK },
      },
      confirmations: 3,
      maxRange: 2000,
    };
  };
  h.deps.confirmPayment = (id) => confirmPaymentFromChain(syncDeps(), id);
  h.deps.confirmBatch = (id) => confirmBatchFromChain(syncDeps(), id);
  owner = await registerAndSignIn(h, 'BUSINESS');
  wallet = (await createVerifiedWallet(h.db, owner.orgId)).address;
});
afterAll(async () => {
  await closeHarness(h);
});

const idem = () => ({ 'idempotency-key': uuid() });

/** A Business payout the browser has reported (SETTLING) with `txHash`, and the log the router would emit for it. */
async function sentPayout() {
  const recipient = (
    await call(createRecipient, '/x', {
      body: { type: 'BUSINESS', name: 'Lagos Design Co', walletAddress: randomAddress() },
      cookie: owner.cookie,
      headers: idem(),
    })
  ).json as { id: string; walletAddress: string };
  const created = await call(createPayment, '/x', {
    body: { recipientId: recipient.id, amount: '10.00' },
    cookie: owner.cookie,
    headers: idem(),
  });
  const { payment, tx } = created.json;
  const txHash = randomTxHash();
  await call(submitted, '/x', {
    body: { txHash },
    params: { id: payment.id },
    cookie: owner.cookie,
  });
  const log: RawRouterLog = {
    eventName: 'PayoutSettled',
    args: {
      ref: tx.ref,
      sender: wallet,
      recipient: tx.recipient,
      token: tx.token,
      amount: BigInt(tx.amountUnits),
      fee: BigInt(tx.feeUnits),
      batchRef: `0x${'0'.repeat(64)}`,
    },
    transactionHash: txHash,
    logIndex: 0,
    blockNumber: BLOCK,
  };
  return { id: payment.id as string, txHash, log };
}

const ask = (id: string, cookie = owner.cookie) =>
  call(confirmPayment, '/x', { method: 'POST', params: { id }, cookie });
const ledgerTxs = (paymentId: string) => h.db.ledgerTransaction.count({ where: { paymentId } });

describe('POST /api/v1/payments/{id}/confirm', () => {
  it('needs a session, and another organization gets 404', async () => {
    const { id } = await sentPayout();
    expect((await call(confirmPayment, '/x', { method: 'POST', params: { id } })).status).toBe(401);
    const stranger = await registerAndSignIn(h, 'BUSINESS');
    expect((await ask(id, stranger.cookie)).status).toBe(404);
  });

  it('pending → 0/3 → 1/3 → 2/3 → completed at 3, and never earlier', async () => {
    const { id, log } = await sentPayout();
    chainState.logs = [log];

    chainState.receipt = 'none';
    const pending = await ask(id);
    expect(pending.status).toBe(200);
    expect(pending.json.progress).toEqual({ state: 'pending' });
    expect(pending.json.payment.status).toBe('SETTLING');

    chainState.receipt = 'success';
    for (const depth of [0, 1, 2]) {
      chainState.head = BLOCK + BigInt(depth);
      const r = await ask(id);
      expect(r.json.progress).toEqual({ state: 'confirming', confirmations: depth, required: 3 });
      expect(r.json.payment.status).toBe('SETTLING');
    }
    expect(await ledgerTxs(id)).toBe(0);

    chainState.head = BLOCK + 3n;
    const done = await ask(id);
    expect(done.json.progress).toEqual({ state: 'applied', events: 1 });
    expect(done.json.payment).toMatchObject({ status: 'COMPLETED' });
    expect(done.json.payment.times.completed).toBeTruthy();
    expect(await ledgerTxs(id)).toBe(1);
  });

  it('asking again after it completed changes nothing (no second ledger entry)', async () => {
    const { id, log } = await sentPayout();
    chainState.logs = [log];
    chainState.receipt = 'success';
    chainState.head = BLOCK + 4n;
    await ask(id);
    const again = await ask(id);
    expect(again.json.progress).toEqual({ state: 'settled' });
    expect(again.json.payment.status).toBe('COMPLETED');
    expect(await ledgerTxs(id)).toBe(1);
    expect(await h.db.chainEvent.count({ where: { txHash: log.transactionHash as string } })).toBe(
      1,
    );
  });

  it('a reverted transaction fails the payment with the reason "reverted"', async () => {
    const { id } = await sentPayout();
    chainState.receipt = 'reverted';
    chainState.logs = [];
    chainState.head = BLOCK + 5n;
    const r = await ask(id);
    expect(r.json.progress).toEqual({ state: 'reverted' });
    expect(r.json.payment).toMatchObject({ status: 'FAILED', failureCode: 'reverted' });
    expect(await ledgerTxs(id)).toBe(0);
  });

  it('a transaction that is on the chain but is not this payment completes nothing', async () => {
    const { id, log } = await sentPayout();
    // The router event is for a DIFFERENT amount: it is recorded, the payment stays "Confirming".
    chainState.logs = [{ ...log, args: { ...log.args, amount: 1n } }];
    chainState.receipt = 'success';
    chainState.head = BLOCK + 6n;
    const r = await ask(id);
    expect(r.json.payment.status).toBe('SETTLING');
    expect(await ledgerTxs(id)).toBe(0);
  });
});

describe('POST /api/v1/public/payments/{paymentId}/confirm', () => {
  async function checkoutPayment() {
    const invoice = await createInvoice(h.db, owner.orgId, 1_250_500_000n);
    const base = makeCtx(h.db, { kind: 'public' }, owner.orgId);
    const payment = await newPayment(base, owner.orgId, { invoiceId: invoice.id });
    const txHash = randomTxHash();
    await transition(base.ctx, payment.id, 'reportTx', { txHash, ref: payment.ref });
    const e = eventFor(payment, { txHash });
    const log: RawRouterLog = {
      eventName: 'PaymentSettled',
      args: {
        ref: e.ref,
        payer: e.from,
        merchant: e.to,
        token: e.token,
        amount: e.amount,
        fee: e.fee,
      },
      transactionHash: txHash,
      logIndex: 0,
      blockNumber: BLOCK,
    };
    return { payment, log };
  }
  const askPublic = (paymentId: string, ref: string) =>
    call(confirmPublic, '/x', { method: 'POST', params: { paymentId }, body: { ref } });

  it('the reference is the secret: a wrong or missing one is 404 / 422', async () => {
    const { payment } = await checkoutPayment();
    expect((await askPublic(payment.id, `0x${'ab'.repeat(32)}`)).status).toBe(404);
    expect(
      (
        await call(confirmPublic, '/x', {
          method: 'POST',
          params: { paymentId: payment.id },
          body: {},
        })
      ).status,
    ).toBe(422);
  });

  it('shows n of 3 and completes the invoice payment at 3 confirmations, once', async () => {
    const { payment, log } = await checkoutPayment();
    chainState.logs = [log];
    chainState.receipt = 'success';
    chainState.head = BLOCK + 1n;
    const early = await askPublic(payment.id, payment.ref);
    expect(early.json.progress).toEqual({ state: 'confirming', confirmations: 1, required: 3 });
    expect(early.json.payment.status).toBe('SETTLING');
    chainState.head = BLOCK + 3n;
    const done = await askPublic(payment.id, payment.ref);
    expect(done.json.payment.status).toBe('COMPLETED');
    expect(done.json.payment.receiptUrl).toBeTruthy();
    expect((await askPublic(payment.id, payment.ref)).json.progress).toEqual({ state: 'settled' });
    expect(await ledgerTxs(payment.id)).toBe(1);
  });
});

describe('POST /api/v1/batches/{id}/confirm', () => {
  it("needs a session and answers 404 for a batch that is not this organization's", async () => {
    expect(
      (await call(confirmBatch, '/x', { method: 'POST', params: { id: uuid() } })).status,
    ).toBe(401);
    expect(
      (
        await call(confirmBatch, '/x', {
          method: 'POST',
          params: { id: uuid() },
          cookie: owner.cookie,
        })
      ).status,
    ).toBe(404);
  });
});
