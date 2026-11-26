import { describe, expect, it } from 'vitest';
import { decodeRouterLog } from './decode';
import type { RawRouterLog } from './decode';

const ctx = { chainId: 31337, contract: '0xRouter', blockTime: new Date('2026-11-25T10:00:00Z') };
const REF = `0x${'AB'.repeat(32)}`;
const ZERO = `0x${'0'.repeat(64)}`;
const log = (eventName: string, args: Record<string, unknown>): RawRouterLog => ({
  eventName,
  args,
  transactionHash: `0x${'CD'.repeat(32)}`,
  logIndex: 4,
  blockNumber: 77n,
});

describe('decodeRouterLog', () => {
  it('PaymentSettled → payer, merchant, amount and the on-chain fee; refs and hashes are lower-case', () => {
    const e = decodeRouterLog(
      log('PaymentSettled', {
        ref: REF,
        payer: '0xPayer',
        merchant: '0xMerchant',
        token: '0xTok',
        amount: 1_000_000n,
        fee: 5_000n,
      }),
      ctx,
    );
    expect(e).toEqual({
      chainId: 31337,
      contract: '0xRouter',
      eventName: 'PaymentSettled',
      txHash: `0x${'cd'.repeat(32)}`,
      logIndex: 4,
      blockNumber: 77n,
      blockTime: ctx.blockTime,
      ref: REF.toLowerCase(),
      from: '0xPayer',
      to: '0xMerchant',
      token: '0xTok',
      amount: 1_000_000n,
      fee: 5_000n,
    });
  });

  it('PayoutSettled → sender and recipient; the zero batchRef means "not in a batch"', () => {
    const base = { ref: REF, sender: '0xS', recipient: '0xR', token: '0xT', amount: 10n, fee: 0n };
    expect(decodeRouterLog(log('PayoutSettled', { ...base, batchRef: ZERO }), ctx)).toMatchObject({
      eventName: 'PayoutSettled',
      from: '0xS',
      to: '0xR',
      batchRef: undefined,
    });
    expect(decodeRouterLog(log('PayoutSettled', { ...base, batchRef: REF }), ctx)).toMatchObject({
      batchRef: REF.toLowerCase(),
    });
  });

  it('BatchSettled → the batch as a whole (batchRef, sender, totals, count)', () => {
    expect(
      decodeRouterLog(
        log('BatchSettled', {
          batchRef: REF,
          sender: '0xS',
          token: '0xT',
          totalAmount: 250n,
          totalFee: 2n,
          count: 25n,
        }),
        ctx,
      ),
    ).toMatchObject({
      eventName: 'BatchSettled',
      ref: REF.toLowerCase(),
      from: '0xS',
      amount: 250n,
      fee: 2n,
      count: 25,
    });
  });

  it('ignores admin events and removed logs, and refuses a log with no position', () => {
    expect(decodeRouterLog(log('TokenAllowed', { token: '0xT', allowed: true }), ctx)).toBeNull();
    expect(decodeRouterLog(log('FeesUpdated', {}), ctx)).toBeNull();
    expect(decodeRouterLog({ ...log('PaymentSettled', {}), removed: true }, ctx)).toBeNull();
    expect(() => decodeRouterLog({ ...log('PaymentSettled', {}), blockNumber: null }, ctx)).toThrow(
      /pending log/,
    );
  });
});
