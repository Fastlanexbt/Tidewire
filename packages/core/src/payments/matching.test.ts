import { describe, expect, it } from 'vitest';
import { diffEvent, evaluateSettlement } from './matching';
import type { MatchablePayment } from './matching';
import type { SettlementEvent } from './types';

const TOKEN = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
const MERCHANT = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const OTHER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const TX = `0x${'ab'.repeat(32)}`;

const payment = (over: Partial<MatchablePayment> = {}): MatchablePayment => ({
  status: 'AWAITING_FUNDING',
  kind: 'INVOICE',
  chainId: 31337,
  tokenAddress: TOKEN,
  beneficiaryAddress: MERCHANT,
  amountUnits: undefined as never,
  amount: 1_000_000n,
  txHash: null,
  logIndex: null,
  ...over,
});

const event = (over: Partial<SettlementEvent> = {}): SettlementEvent => ({
  chainId: 31337,
  contract: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512',
  eventName: 'PaymentSettled',
  txHash: TX,
  logIndex: 3,
  blockNumber: 10n,
  blockTime: new Date('2026-11-24T12:00:00Z'),
  ref: `0x${'11'.repeat(32)}`,
  from: OTHER,
  to: MERCHANT,
  token: TOKEN,
  amount: 1_000_000n,
  fee: 5_000n,
  ...over,
});

describe('evaluateSettlement: a funded payment', () => {
  it('an exact match settles (addresses compare case-insensitively)', () => {
    expect(evaluateSettlement(payment(), event()).kind).toBe('settle');
    expect(
      evaluateSettlement(
        payment(),
        event({ to: MERCHANT.toLowerCase(), token: TOKEN.toUpperCase().replace('0X', '0x') }),
      ).kind,
    ).toBe('settle');
    expect(evaluateSettlement(payment({ status: 'SETTLING' }), event()).kind).toBe('settle');
  });

  it.each([
    ['a SMALLER amount', event({ amount: 999_999n }), 'amount'],
    ['a LARGER amount', event({ amount: 1_000_001n }), 'amount'],
    ['the wrong token', event({ token: OTHER }), 'token'],
    ['the wrong merchant wallet', event({ to: OTHER }), 'beneficiary'],
    ['the wrong chain', event({ chainId: 1990 }), 'chainId'],
  ])('%s is a mismatch_seen (recorded; it never changes the payment)', (_name, ev, field) => {
    const out = evaluateSettlement(payment(), ev);
    expect(out.kind).toBe('mismatch_seen');
    if (out.kind === 'mismatch_seen') {
      expect(out.failureCode).toBe('settlement_mismatch');
      expect(out.diffs.map((d) => d.field)).toContain(field);
    }
  });

  it('reports every difference at once', () => {
    const out = evaluateSettlement(payment(), event({ amount: 1n, token: OTHER, to: OTHER }));
    expect(out.kind === 'mismatch_seen' && out.diffs.map((d) => d.field).sort()).toEqual([
      'amount',
      'beneficiary',
      'token',
    ]);
  });

  it('an IN payment expects PaymentSettled, an OUT payment expects PayoutSettled', () => {
    expect(evaluateSettlement(payment(), event({ eventName: 'PayoutSettled' })).kind).toBe(
      'mismatch_seen',
    );
    const out = payment({ kind: 'PAYOUT' });
    expect(evaluateSettlement(out, event({ eventName: 'PayoutSettled' })).kind).toBe('settle');
    expect(evaluateSettlement(out, event({ eventName: 'PaymentSettled' })).kind).toBe(
      'mismatch_seen',
    );
  });
});

describe('evaluateSettlement: OUT payments need a known sender wallet', () => {
  const payout = payment({ kind: 'PAYOUT' });
  const ev = event({ eventName: 'PayoutSettled' });

  it('settles when the sender is one of the organization wallets', () => {
    expect(evaluateSettlement(payout, ev, { senderIsOrgWallet: true }).kind).toBe('settle');
  });

  it('an unknown sender, with everything else right, is "unexpected_sender"', () => {
    const out = evaluateSettlement(payout, ev, { senderIsOrgWallet: false });
    expect(out.kind).toBe('mismatch_seen');
    if (out.kind === 'mismatch_seen') expect(out.failureCode).toBe('unexpected_sender');
  });

  it('an unknown sender plus another difference is a plain settlement_mismatch', () => {
    const out = evaluateSettlement(payout, { ...ev, amount: 5n }, { senderIsOrgWallet: false });
    if (out.kind === 'mismatch_seen') expect(out.failureCode).toBe('settlement_mismatch');
    expect(out.kind).toBe('mismatch_seen');
  });
});

describe('evaluateSettlement: by payment status', () => {
  it.each(['EXPIRED', 'FAILED', 'CANCELLED'] as const)(
    'money arriving for a %s payment is a late settlement (matching or not)',
    (status) => {
      expect(evaluateSettlement(payment({ status }), event()).kind).toBe('late');
      const wrong = evaluateSettlement(payment({ status }), event({ amount: 5n }));
      expect(wrong.kind === 'late' && wrong.diffs.length).toBe(1);
    },
  );

  it('replaying the SAME event on a finished payment is a no-op', () => {
    for (const status of ['SETTLED_ON_CHAIN', 'COMPLETED'] as const) {
      const done = payment({ status, txHash: TX, logIndex: 3 });
      expect(evaluateSettlement(done, event())).toEqual({
        kind: 'noop',
        reason: 'already_applied',
      });
      expect(
        evaluateSettlement(done, event({ txHash: TX.toUpperCase().replace('0X', '0x') })).kind,
      ).toBe('noop');
    }
  });

  it('a DIFFERENT event reusing the ref of a finished payment is recorded but never changes it (dust front-run)', () => {
    const done = payment({ status: 'COMPLETED', txHash: TX, logIndex: 3 });
    const out = evaluateSettlement(done, event({ txHash: `0x${'cd'.repeat(32)}`, amount: 1n }));
    expect(out.kind).toBe('ignore');
    if (out.kind === 'ignore') expect(out.reason).toBe('ref_reused_after_settlement');
    // same tx but another log index is also a different event
    expect(evaluateSettlement(done, event({ logIndex: 4 })).kind).toBe('ignore');
  });

  it('events for UNDER_REVIEW, DRAFT and PENDING_APPROVAL payments are recorded only', () => {
    expect(evaluateSettlement(payment({ status: 'UNDER_REVIEW' }), event())).toMatchObject({
      kind: 'ignore',
      reason: 'under_review',
    });
    expect(evaluateSettlement(payment({ status: 'DRAFT' }), event())).toMatchObject({
      kind: 'ignore',
      reason: 'not_yet_payable',
    });
    expect(evaluateSettlement(payment({ status: 'PENDING_APPROVAL' }), event())).toMatchObject({
      kind: 'ignore',
      reason: 'not_yet_payable',
    });
  });
});

describe('diffEvent', () => {
  it('is empty for an exact match', () => {
    expect(diffEvent(payment(), event(), true)).toEqual([]);
  });
});
