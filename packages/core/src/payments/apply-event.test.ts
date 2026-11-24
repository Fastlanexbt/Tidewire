import type { PrismaClient } from '@tidewire/db';
import { decimalToBigInt } from '@tidewire/db';
import { createTestDb } from '@tidewire/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accountBalance } from '../ledger';
import {
  as,
  createInvoice,
  createOrgFixture,
  createVerifiedWallet,
  eventFor,
  makeCtx,
  newPayment,
  randomAddress,
  randomTxHash,
} from '../testing';
import { applyChainEvent } from './apply-event';
import { mirrorRef } from './ref';
import { transition } from './state-machine';

let db: PrismaClient;
let admin: string;
beforeAll(async () => {
  db = createTestDb();
  admin = (
    await db.user.create({
      data: { email: `admin-${randomTxHash().slice(2, 12)}@tidewire.test`, name: 'Platform admin' },
    })
  ).id;
});
afterAll(async () => {
  await db.$disconnect();
});

const AMOUNT = 1_250_500_000n;
const system = (orgId: string) => makeCtx(db, { kind: 'system' }, orgId);
const ledgerTxs = (paymentId: string) => db.ledgerTransaction.count({ where: { paymentId } });
const chainEventOf = (e: { txHash: string; logIndex: number }) =>
  db.chainEvent.findUniqueOrThrow({
    where: { chainId_txHash_logIndex: { chainId: 31337, txHash: e.txHash, logIndex: e.logIndex } },
  });
const statusOf = async (id: string) =>
  (await db.payment.findUniqueOrThrow({ where: { id } })).status;

describe.concurrent(
  'dust griefing: a mismatched event is recorded and never freezes a payment',
  () => {
    it('a 1-unit transfer with the ref is RECORDED: status unchanged, ChainEvent + mismatch_seen event + unmatched incoming for the merchant', async () => {
      const org = await createOrgFixture(db);
      const invoice = await createInvoice(db, org.orgId, AMOUNT);
      const base = system(org.orgId);
      const p = await newPayment(base, org.orgId, { invoiceId: invoice.id });
      const dust = eventFor(p, { amount: 1n, fee: 0n });

      const r = await applyChainEvent(base.ctx, dust);
      expect(r.kind).toBe('mismatch_seen');
      if (r.kind !== 'mismatch_seen') return;
      expect(r.failureCode).toBe('settlement_mismatch');
      expect(r.diffs.map((d) => d.field)).toEqual(['amount']);

      expect(await statusOf(p.id)).toBe('AWAITING_FUNDING'); // NOT frozen
      const events = await db.paymentEvent.findMany({
        where: { paymentId: p.id, reason: 'mismatch_seen' },
      });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        fromStatus: 'AWAITING_FUNDING',
        toStatus: 'AWAITING_FUNDING',
        source: 'INDEXER',
      });

      const ce = await chainEventOf(dust);
      expect(ce).toMatchObject({ ref: p.ref, error: 'mismatch_seen' });
      expect(ce.processedAt).not.toBeNull();

      const unmatched = await db.unmatchedIncoming.findMany({
        where: { organizationId: org.orgId },
      });
      expect(unmatched).toHaveLength(1);
      expect(unmatched[0]).toMatchObject({
        id: r.unmatchedIncomingId,
        paymentId: p.id,
        chainEventId: ce.id,
        ref: p.ref,
        txHash: dust.txHash,
        reason: 'settlement_mismatch',
        fromAddress: dust.from,
        toAddress: p.beneficiaryAddress,
      });
      expect(decimalToBigInt(unmatched[0]?.amountUnits as never)).toBe(1n);

      // Nothing was booked: not as revenue, not on the invoice.
      expect(await ledgerTxs(p.id)).toBe(0);
      expect((await accountBalance(db, 'org:revenue_collected', org.orgId)).balance).toBe(0n);
      expect(
        decimalToBigInt(
          (await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).paidUnits,
        ),
      ).toBe(0n);
    });

    it('the matching payment that arrives LATER settles normally; the dust stays logged and is not revenue', async () => {
      const org = await createOrgFixture(db);
      const invoice = await createInvoice(db, org.orgId, AMOUNT);
      const base = system(org.orgId);
      const p = await newPayment(base, org.orgId, { invoiceId: invoice.id });
      await applyChainEvent(base.ctx, eventFor(p, { amount: 1n, fee: 0n }));
      const real = await applyChainEvent(base.ctx, eventFor(p));
      expect(real.kind).toBe('settled');
      if (real.kind === 'settled')
        expect(real.transition).toMatchObject({ from: 'AWAITING_FUNDING', to: 'COMPLETED' });
      expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe(
        'PAID',
      );
      expect((await accountBalance(db, 'org:revenue_collected', org.orgId)).balance).toBe(AMOUNT); // not AMOUNT + 1
      expect(await db.unmatchedIncoming.count({ where: { paymentId: p.id } })).toBe(1);
      expect(await ledgerTxs(p.id)).toBe(1);
    });

    it('the dust can come AFTER the real payment too: the settled payment is untouched, the stray is logged', async () => {
      const org = await createOrgFixture(db);
      const base = system(org.orgId);
      const p = await newPayment(base, org.orgId);
      await applyChainEvent(base.ctx, eventFor(p));
      const late = await applyChainEvent(base.ctx, eventFor(p, { amount: 5n, fee: 0n }));
      expect(late).toMatchObject({ kind: 'ignored', reason: 'ref_reused_after_settlement' });
      expect(await statusOf(p.id)).toBe('COMPLETED');
      expect(
        await db.unmatchedIncoming.count({
          where: { paymentId: p.id, reason: 'ref_reused_after_settlement' },
        }),
      ).toBe(1);
      expect(await ledgerTxs(p.id)).toBe(1);
    });

    it('works while SETTLING, and for a wrong token sent to the merchant wallet', async () => {
      const org = await createOrgFixture(db);
      const base = makeCtx(db, { kind: 'public' }, org.orgId);
      const p = await newPayment(base, org.orgId);
      await transition(base.ctx, p.id, 'reportTx', { txHash: randomTxHash(), ref: p.ref });
      const r = await applyChainEvent(base.ctx, eventFor(p, { token: randomAddress() }));
      expect(r.kind).toBe('mismatch_seen');
      expect(await statusOf(p.id)).toBe('SETTLING');
      expect(await db.unmatchedIncoming.count({ where: { paymentId: p.id } })).toBe(1);
    });

    it("a transfer to a DIFFERENT wallet is recorded on the payment but is not the merchant's incoming money", async () => {
      const org = await createOrgFixture(db);
      const base = system(org.orgId);
      const p = await newPayment(base, org.orgId);
      const r = await applyChainEvent(base.ctx, eventFor(p, { to: randomAddress() }));
      expect(r).toMatchObject({ kind: 'mismatch_seen', unmatchedIncomingId: null });
      expect(await db.unmatchedIncoming.count({ where: { paymentId: p.id } })).toBe(0);
      expect(
        await db.paymentEvent.count({ where: { paymentId: p.id, reason: 'mismatch_seen' } }),
      ).toBe(1);
      expect(await statusOf(p.id)).toBe('AWAITING_FUNDING');
    });

    it('replaying the same dust event changes nothing (one ChainEvent, one mismatch_seen, one unmatched row)', async () => {
      const org = await createOrgFixture(db);
      const base = system(org.orgId);
      const p = await newPayment(base, org.orgId);
      const dust = eventFor(p, { amount: 2n, fee: 0n });
      const first = await applyChainEvent(base.ctx, dust);
      const replay = await applyChainEvent(base.ctx, dust);
      expect(first.kind).toBe('mismatch_seen');
      expect(replay.kind).toBe('mismatch_seen');
      if (replay.kind === 'mismatch_seen') expect(replay.transition.noop).toBe(true);
      expect(await db.chainEvent.count({ where: { ref: p.ref } })).toBe(1);
      expect(
        await db.paymentEvent.count({ where: { paymentId: p.id, reason: 'mismatch_seen' } }),
      ).toBe(1);
      expect(await db.unmatchedIncoming.count({ where: { paymentId: p.id } })).toBe(1);
      expect(base.jobs.named('notify')).toHaveLength(1);
    });

    it('PARALLEL replays of the same dust event still leave one of everything', async () => {
      const org = await createOrgFixture(db);
      const base = system(org.orgId);
      const p = await newPayment(base, org.orgId);
      const dust = eventFor(p, { amount: 3n, fee: 0n });
      await Promise.all([
        applyChainEvent(base.ctx, dust),
        applyChainEvent(base.ctx, dust),
        applyChainEvent(base.ctx, dust),
      ]);
      expect(await db.chainEvent.count({ where: { ref: p.ref } })).toBe(1);
      expect(
        await db.paymentEvent.count({ where: { paymentId: p.id, reason: 'mismatch_seen' } }),
      ).toBe(1);
      expect(await db.unmatchedIncoming.count({ where: { paymentId: p.id } })).toBe(1);
    });

    it('an OUT payment: a different amount or an unknown sender is recorded (no merchant "incoming"); the right sender settles', async () => {
      const org = await createOrgFixture(db);
      const base = system(org.orgId);
      const walletAddress = randomAddress();
      await createVerifiedWallet(db, org.orgId, walletAddress);
      const make = () =>
        newPayment(base, org.orgId, {
          direction: 'OUT',
          kind: 'PAYOUT',
          initialStatus: 'AWAITING_FUNDING',
          amountUnits: 10_000_000n,
          feeBps: 0,
        });

      const stranger = await make();
      const s = await applyChainEvent(base.ctx, eventFor(stranger)); // sender is nobody we know
      expect(s).toMatchObject({
        kind: 'mismatch_seen',
        failureCode: 'unexpected_sender',
        unmatchedIncomingId: null,
      });
      expect(await statusOf(stranger.id)).toBe('AWAITING_FUNDING');

      const wrongAmount = await make();
      expect(
        (
          await applyChainEvent(
            base.ctx,
            eventFor(wrongAmount, { from: walletAddress, amount: 9n }),
          )
        ).kind,
      ).toBe('mismatch_seen');
      expect(await db.unmatchedIncoming.count({ where: { organizationId: org.orgId } })).toBe(0);

      const good = await make();
      expect((await applyChainEvent(base.ctx, eventFor(good, { from: walletAddress }))).kind).toBe(
        'settled',
      );
      expect(await statusOf(good.id)).toBe('COMPLETED');
    });

    it('events for a payment that is UNDER_REVIEW are only recorded (and the stray is logged)', async () => {
      const org = await createOrgFixture(db);
      const base = system(org.orgId);
      const p = await newPayment(base, org.orgId);
      await applyChainEvent(base.ctx, eventFor(p, { amount: 1n, fee: 0n }));
      base.clock.advance(31 * 60_000);
      expect((await transition(as(base, { kind: 'system' }), p.id, 'expire')).to).toBe(
        'UNDER_REVIEW',
      );
      const r = await applyChainEvent(base.ctx, eventFor(p, { amount: 2n, fee: 0n }));
      expect(r).toMatchObject({ kind: 'ignored', reason: 'under_review' });
      expect(await db.unmatchedIncoming.count({ where: { paymentId: p.id } })).toBe(2);
      expect(await statusOf(p.id)).toBe('UNDER_REVIEW');
    });

    it('an unknown ref is recorded on the ChainEvent and nothing else happens', async () => {
      const org = await createOrgFixture(db);
      const base = system(org.orgId);
      const p = await newPayment(base, org.orgId);
      const stray = eventFor(p, { ref: `0x${randomTxHash().slice(2)}` });
      expect(await applyChainEvent(base.ctx, stray)).toEqual({ kind: 'unknown_ref' });
      expect(await chainEventOf(stray)).toMatchObject({ error: 'unknown_ref' });
    });

    it("the caller's actor is irrelevant: even a signed-in user context applies events as the indexer", async () => {
      const org = await createOrgFixture(db, { members: { owner: 'OWNER' } });
      const base = makeCtx(
        db,
        { kind: 'user', userId: org.userIds.owner as string, role: 'OWNER' },
        org.orgId,
      );
      const p = await newPayment(base, org.orgId);
      expect((await applyChainEvent(base.ctx, eventFor(p))).kind).toBe('settled');
    });
  },
);

describe.concurrent('a payment that ENDS with mismatches and no match goes to UNDER_REVIEW', () => {
  it('expire: with a mismatch seen → UNDER_REVIEW (not EXPIRED); still refused before the deadline', async () => {
    const org = await createOrgFixture(db);
    const base = system(org.orgId);
    const p = await newPayment(base, org.orgId);
    await applyChainEvent(base.ctx, eventFor(p, { amount: 1n, fee: 0n }));
    const sys = as(base, { kind: 'system' });
    await expect(transition(sys, p.id, 'expire')).rejects.toThrow(/not_expired/);
    base.clock.advance(31 * 60_000);
    const r = await transition(sys, p.id, 'expire');
    expect(r.to).toBe('UNDER_REVIEW');
    expect(r.payment).toMatchObject({ failureCode: 'settlement_mismatch' });
    expect(r.payment.failureMessage).toContain('did not match');
    const ev = await db.paymentEvent.findFirstOrThrow({
      where: { paymentId: p.id, toStatus: 'UNDER_REVIEW' },
    });
    expect(ev).toMatchObject({ reason: 'expired_with_mismatches', source: 'SYSTEM' });
  });

  it('expire: with NO mismatch it is a plain EXPIRED', async () => {
    const org = await createOrgFixture(db);
    const base = system(org.orgId);
    const p = await newPayment(base, org.orgId);
    base.clock.advance(31 * 60_000);
    expect((await transition(as(base, { kind: 'system' }), p.id, 'expire')).to).toBe('EXPIRED');
  });

  it('reconciler finalising a SETTLING payment: failed with mismatches seen → UNDER_REVIEW; without → FAILED', async () => {
    const org = await createOrgFixture(db);
    const base = makeCtx(db, { kind: 'public' }, org.orgId);
    const reconciler = as(base, { kind: 'reconciler' });

    const withDust = await newPayment(base, org.orgId);
    await transition(base.ctx, withDust.id, 'reportTx', {
      txHash: randomTxHash(),
      ref: withDust.ref,
    });
    await applyChainEvent(base.ctx, eventFor(withDust, { amount: 4n, fee: 0n }));
    const r = await transition(reconciler, withDust.id, 'txFailed', { reason: 'tx_not_found' });
    expect(r.to).toBe('UNDER_REVIEW');
    expect(r.payment.failureCode).toBe('settlement_mismatch');
    expect(r.payment.failureMessage).toContain('tx_not_found');

    const clean = await newPayment(base, org.orgId);
    await transition(base.ctx, clean.id, 'reportTx', { txHash: randomTxHash(), ref: clean.ref });
    expect((await transition(reconciler, clean.id, 'txFailed', { reason: 'reverted' })).to).toBe(
      'FAILED',
    );
  });

  it('a bad failure reason is still refused when mismatches were seen', async () => {
    const org = await createOrgFixture(db);
    const base = makeCtx(db, { kind: 'public' }, org.orgId);
    const p = await newPayment(base, org.orgId);
    await transition(base.ctx, p.id, 'reportTx', { txHash: randomTxHash(), ref: p.ref });
    await applyChainEvent(base.ctx, eventFor(p, { amount: 4n, fee: 0n }));
    await expect(
      transition(as(base, { kind: 'reconciler' }), p.id, 'txFailed', { reason: 'because' }),
    ).rejects.toThrow(/bad_reason/);
  });

  it('a matching payment that arrives before the deadline wins, so the payment never reaches review', async () => {
    const org = await createOrgFixture(db);
    const base = system(org.orgId);
    const p = await newPayment(base, org.orgId);
    await applyChainEvent(base.ctx, eventFor(p, { amount: 1n, fee: 0n }));
    await applyChainEvent(base.ctx, eventFor(p));
    base.clock.advance(31 * 60_000);
    await expect(transition(as(base, { kind: 'system' }), p.id, 'expire')).rejects.toThrow(); // COMPLETED is final
    expect(await statusOf(p.id)).toBe('COMPLETED');
  });
});

describe.concurrent(
  'INTERNAL_TRANSFER with no single receiving organization → UNDER_REVIEW (never throws, never retries)',
  () => {
    const internal = (
      base: ReturnType<typeof system>,
      orgId: string,
      beneficiaryAddress?: string,
    ) =>
      newPayment(base, orgId, {
        direction: 'OUT',
        kind: 'INTERNAL_TRANSFER',
        initialStatus: 'AWAITING_FUNDING',
        amountUnits: 200_000_000n,
        feeBps: 0,
        ...(beneficiaryAddress ? { beneficiaryAddress } : {}),
      });

    it('no receiving org: applyChainEvent returns held_for_review, no ledger, ChainEvent processed; a replay is a clean no-op', async () => {
      const sender = await createOrgFixture(db);
      const base = system(sender.orgId);
      const walletAddress = randomAddress();
      await createVerifiedWallet(db, sender.orgId, walletAddress);
      const p = await internal(base, sender.orgId);
      const event = eventFor(p, { from: walletAddress });

      const r = await applyChainEvent(base.ctx, event); // must not throw
      expect(r).toMatchObject({
        kind: 'held_for_review',
        failureCode: 'internal_receiver_not_found',
      });
      if (r.kind === 'held_for_review')
        expect(r.transition).toMatchObject({ from: 'AWAITING_FUNDING', to: 'UNDER_REVIEW' });
      const row = await db.payment.findUniqueOrThrow({ where: { id: p.id } });
      expect(row).toMatchObject({
        status: 'UNDER_REVIEW',
        failureCode: 'internal_receiver_not_found',
      });
      expect(await ledgerTxs(p.id)).toBe(0);
      expect(await db.payment.count({ where: { mirrorOfId: p.id } })).toBe(0);
      const ce = await chainEventOf(event);
      expect(ce).toMatchObject({ error: 'internal_receiver_not_found' });
      expect(ce.processedAt).not.toBeNull();

      // The indexer may see the same log again (restart, reorg replay): nothing throws, nothing changes.
      const replay = await applyChainEvent(base.ctx, event);
      expect(replay).toMatchObject({ kind: 'ignored', reason: 'under_review' });
      expect(await statusOf(p.id)).toBe('UNDER_REVIEW');
      expect(
        await db.paymentEvent.count({ where: { paymentId: p.id, toStatus: 'UNDER_REVIEW' } }),
      ).toBe(1);
    });

    it('an AMBIGUOUS receiver (two orgs verified the wallet) is held for review the same way', async () => {
      const [sender, a, b] = await Promise.all([
        createOrgFixture(db),
        createOrgFixture(db),
        createOrgFixture(db),
      ]);
      const address = randomAddress();
      await Promise.all([
        createVerifiedWallet(db, a.orgId, address),
        createVerifiedWallet(db, b.orgId, address),
      ]);
      const base = system(sender.orgId);
      const p = await internal(base, sender.orgId, address);
      const walletAddress = randomAddress();
      await createVerifiedWallet(db, sender.orgId, walletAddress);
      const r = await applyChainEvent(base.ctx, eventFor(p, { from: walletAddress }));
      expect(r.kind).toBe('held_for_review');
      expect(await statusOf(p.id)).toBe('UNDER_REVIEW');
    });

    it('also from SETTLING', async () => {
      const sender = await createOrgFixture(db, { members: { owner: 'OWNER' } });
      const user = makeCtx(
        db,
        { kind: 'user', userId: sender.userIds.owner as string, role: 'OWNER' },
        sender.orgId,
      );
      const p = await internal(user, sender.orgId);
      await transition(user.ctx, p.id, 'reportTx', { txHash: randomTxHash() });
      const walletAddress = randomAddress();
      await createVerifiedWallet(db, sender.orgId, walletAddress);
      const r = await applyChainEvent(user.ctx, eventFor(p, { from: walletAddress }));
      expect(r).toMatchObject({ kind: 'held_for_review' });
      if (r.kind === 'held_for_review') expect(r.transition.from).toBe('SETTLING');
    });

    it('an admin cannot accept it while there is still no single receiving org, but can after the receiver verifies the wallet (mirror + receiver ledger)', async () => {
      const [sender, receiver] = await Promise.all([createOrgFixture(db), createOrgFixture(db)]);
      const base = system(sender.orgId);
      const target = randomAddress();
      const p = await internal(base, sender.orgId, target);
      const senderWallet = randomAddress();
      await createVerifiedWallet(db, sender.orgId, senderWallet);
      await applyChainEvent(base.ctx, eventFor(p, { from: senderWallet }));
      const adminCtx = as(base, { kind: 'admin', userId: admin });

      await expect(transition(adminCtx, p.id, 'adminAccept', { reason: 'try it' })).rejects.toThrow(
        /internal_receiver_not_found/,
      );
      expect(await statusOf(p.id)).toBe('UNDER_REVIEW');

      await createVerifiedWallet(db, receiver.orgId, target); // the receiving entity now proves the wallet
      const r = await transition(adminCtx, p.id, 'adminAccept', {
        reason: 'receiver verified its wallet',
      });
      expect(r.to).toBe('COMPLETED');
      const mirror = await db.payment.findFirstOrThrow({ where: { mirrorOfId: p.id } });
      expect(mirror).toMatchObject({
        organizationId: receiver.orgId,
        status: 'COMPLETED',
        ref: mirrorRef(p.ref),
      });
      expect((await accountBalance(db, 'org:internal_transfers_in', receiver.orgId)).balance).toBe(
        200_000_000n,
      );
      expect((await accountBalance(db, 'org:internal_transfers_out', sender.orgId)).balance).toBe(
        200_000_000n,
      );
    });

    it('with exactly one receiving org the same event simply settles (no hold)', async () => {
      const [sender, receiver] = await Promise.all([createOrgFixture(db), createOrgFixture(db)]);
      const target = randomAddress();
      await createVerifiedWallet(db, receiver.orgId, target);
      const base = system(sender.orgId);
      const senderWallet = randomAddress();
      await createVerifiedWallet(db, sender.orgId, senderWallet);
      const p = await internal(base, sender.orgId, target);
      expect((await applyChainEvent(base.ctx, eventFor(p, { from: senderWallet }))).kind).toBe(
        'settled',
      );
      expect(await db.payment.count({ where: { mirrorOfId: p.id } })).toBe(1);
    });

    it('a plain TRANSFER to a wallet outside Tidewire is NOT held: it settles with no mirror', async () => {
      const sender = await createOrgFixture(db);
      const base = system(sender.orgId);
      const senderWallet = randomAddress();
      await createVerifiedWallet(db, sender.orgId, senderWallet);
      const p = await newPayment(base, sender.orgId, {
        direction: 'OUT',
        kind: 'TRANSFER',
        initialStatus: 'AWAITING_FUNDING',
        amountUnits: 5_000_000n,
        feeBps: 0,
      });
      expect((await applyChainEvent(base.ctx, eventFor(p, { from: senderWallet }))).kind).toBe(
        'settled',
      );
      expect(await db.payment.count({ where: { mirrorOfId: p.id } })).toBe(0);
    });
  },
);

describe.concurrent('quotedAmountUnits: set at creation, never overwritten', () => {
  it('createPayment sets it equal to the amount; a normal settlement leaves both equal', async () => {
    const org = await createOrgFixture(db);
    const base = system(org.orgId);
    const p = await newPayment(base, org.orgId);
    expect(decimalToBigInt(p.quotedAmountUnits)).toBe(AMOUNT);
    await applyChainEvent(base.ctx, eventFor(p));
    const done = await db.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(decimalToBigInt(done.quotedAmountUnits)).toBe(AMOUNT);
    expect(decimalToBigInt(done.amountUnits)).toBe(AMOUNT);
  });

  it('accept_as_settled of an UNDER-payment: amountUnits (and fee/net) become the on-chain values, quotedAmountUnits keeps the quote', async () => {
    const org = await createOrgFixture(db);
    const invoice = await createInvoice(db, org.orgId, AMOUNT);
    const base = system(org.orgId);
    const p = await newPayment(base, org.orgId, { invoiceId: invoice.id });
    const under = AMOUNT - 100_000_000n;
    const onChainFee = (under * 50n) / 10_000n;
    await applyChainEvent(base.ctx, eventFor(p, { amount: under, fee: onChainFee }));
    base.clock.advance(31 * 60_000);
    await transition(as(base, { kind: 'system' }), p.id, 'expire'); // → UNDER_REVIEW
    const r = await transition(as(base, { kind: 'admin', userId: admin }), p.id, 'adminAccept', {
      reason: 'customer paid short',
    });
    expect(r.to).toBe('COMPLETED');
    expect(decimalToBigInt(r.payment.amountUnits)).toBe(under);
    expect(decimalToBigInt(r.payment.feeUnits)).toBe(onChainFee);
    expect(decimalToBigInt(r.payment.netUnits)).toBe(under - onChainFee);
    expect(decimalToBigInt(r.payment.quotedAmountUnits)).toBe(AMOUNT); // the quote survives
    const row = await db.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(decimalToBigInt(row.quotedAmountUnits)).toBe(AMOUNT);
    expect(decimalToBigInt(row.amountUnits)).toBe(under);
    // The invoice is credited with what actually arrived.
    expect(
      decimalToBigInt(
        (await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).paidUnits,
      ),
    ).toBe(under);
  });

  it('accept_as_settled of an OVER-payment keeps the quote as well', async () => {
    const org = await createOrgFixture(db);
    const base = system(org.orgId);
    const p = await newPayment(base, org.orgId);
    const over = AMOUNT + 50_000_000n;
    await applyChainEvent(base.ctx, eventFor(p, { amount: over }));
    base.clock.advance(31 * 60_000);
    await transition(as(base, { kind: 'system' }), p.id, 'expire');
    const r = await transition(as(base, { kind: 'admin', userId: admin }), p.id, 'adminAccept', {
      reason: 'customer overpaid',
    });
    expect(decimalToBigInt(r.payment.amountUnits)).toBe(over);
    expect(decimalToBigInt(r.payment.quotedAmountUnits)).toBe(AMOUNT);
  });

  it('a mirror payment records what arrived as its quote', async () => {
    const [sender, receiver] = await Promise.all([createOrgFixture(db), createOrgFixture(db)]);
    const target = randomAddress();
    await createVerifiedWallet(db, receiver.orgId, target);
    const senderWallet = randomAddress();
    await createVerifiedWallet(db, sender.orgId, senderWallet);
    const base = system(sender.orgId);
    const p = await newPayment(base, sender.orgId, {
      direction: 'OUT',
      kind: 'TRANSFER',
      initialStatus: 'AWAITING_FUNDING',
      amountUnits: 30_000_000n,
      feeBps: 0,
      beneficiaryAddress: target,
    });
    await applyChainEvent(base.ctx, eventFor(p, { from: senderWallet }));
    const mirror = await db.payment.findFirstOrThrow({ where: { mirrorOfId: p.id } });
    expect(decimalToBigInt(mirror.quotedAmountUnits)).toBe(30_000_000n);
  });
});
