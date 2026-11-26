import { describe, expect, it } from 'vitest';
import {
  decideQiePrice,
  estimateFeeUsd,
  batchGasLimit,
  gasUnitsFor,
  ORACLE_MAX_AGE_SECONDS,
  scalePrice,
} from './index';
import type { FeedReading } from './index';

const NOW = 1_795_700_000;
/** The reading seen on mainnet on 26 Nov 2026: 0.16169888 USD, 8 decimals. */
const feed = (over: Partial<FeedReading> = {}): FeedReading => ({
  roundId: 20_349n,
  answer: 16_169_888n,
  decimals: 8,
  updatedAt: NOW - 600,
  ...over,
});

describe('decideQiePrice: oracle first, then QIEDEX, hidden only when neither can be trusted', () => {
  it('(a) a fresh oracle that agrees with QIEDEX is used, source "oracle"', () => {
    const r = decideQiePrice({ feed: feed(), dexUsd: 0.15884149502080386, nowSeconds: NOW });
    expect(r).toMatchObject({
      available: true,
      source: 'oracle',
      answer: 16_169_888n,
      decimals: 8,
      ageSeconds: 600,
    });
    expect(r.available && r.deviationBps).toBe(179); // |0.16169888 − 0.1588415| / 0.1588415 = 1.8%
  });

  it('(a) a fresh oracle is used on its own when QIEDEX cannot be read', () => {
    for (const dexUsd of [null, 0, 'abc'] as const) {
      expect(decideQiePrice({ feed: feed(), dexUsd, nowSeconds: NOW })).toMatchObject({
        available: true,
        source: 'oracle',
        deviationBps: 0,
      });
    }
  });

  it('(b) a feed MORE than one hour old falls back to QIEDEX, labelled as such; an hour exactly is still the oracle', () => {
    const stale = decideQiePrice({
      feed: feed({ updatedAt: NOW - ORACLE_MAX_AGE_SECONDS - 1 }),
      dexUsd: 0.1588,
      nowSeconds: NOW,
    });
    expect(stale).toMatchObject({
      available: true,
      source: 'qiedex',
      answer: 15_880_000n,
      decimals: 8,
      ageSeconds: 0,
    });
    expect(
      decideQiePrice({
        feed: feed({ updatedAt: NOW - ORACLE_MAX_AGE_SECONDS }),
        dexUsd: 0.1588,
        nowSeconds: NOW,
      }),
    ).toMatchObject({ source: 'oracle' });
  });

  it('(b) an unreadable, nonsensical or future-dated feed also falls back to QIEDEX', () => {
    for (const bad of [
      null,
      feed({ answer: 0n }),
      feed({ answer: -5n }),
      feed({ updatedAt: 0 }),
      feed({ updatedAt: NOW + 3600 }),
      feed({ decimals: 99 }),
    ]) {
      expect(decideQiePrice({ feed: bad, dexUsd: 0.16, nowSeconds: NOW })).toMatchObject({
        available: true,
        source: 'qiedex',
      });
    }
  });

  it('(b) a stale feed is NOT compared with QIEDEX: even a very different QIEDEX price is used as it is', () => {
    const r = decideQiePrice({
      feed: feed({ updatedAt: NOW - 7200 }),
      dexUsd: 0.1,
      nowSeconds: NOW,
    });
    expect(r).toMatchObject({ available: true, source: 'qiedex', answer: 10_000_000n });
  });

  it('(c) both fresh and more than 5% apart: hidden; exactly 5% or less: shown', () => {
    expect(decideQiePrice({ feed: feed(), dexUsd: 0.15, nowSeconds: NOW })).toEqual({
      available: false,
      reason: 'mismatch',
    });
    expect(decideQiePrice({ feed: feed(), dexUsd: '0.15399893', nowSeconds: NOW }).available).toBe(
      true,
    ); // 5.0000%
    expect(decideQiePrice({ feed: feed(), dexUsd: '0.15390000', nowSeconds: NOW })).toEqual({
      available: false,
      reason: 'mismatch',
    });
  });

  it('(c) hidden when neither source is usable', () => {
    expect(decideQiePrice({ feed: null, dexUsd: null, nowSeconds: NOW })).toEqual({
      available: false,
      reason: 'unavailable',
    });
    expect(
      decideQiePrice({ feed: feed({ updatedAt: NOW - 9999 }), dexUsd: 0, nowSeconds: NOW }),
    ).toEqual({ available: false, reason: 'unavailable' });
    expect(decideQiePrice({ feed: feed({ answer: 0n }), dexUsd: 'x', nowSeconds: NOW })).toEqual({
      available: false,
      reason: 'unavailable',
    });
  });
});
describe('scalePrice', () => {
  it('scales numbers and decimal strings to the feed decimals, and refuses nonsense', () => {
    expect(scalePrice('0.16169888', 8)).toBe(16_169_888n);
    expect(scalePrice('1', 8)).toBe(100_000_000n);
    expect(scalePrice(0.5, 8)).toBe(50_000_000n);
    expect(scalePrice('abc', 8)).toBeNull();
    expect(scalePrice('-1', 8)).toBeNull();
    expect(scalePrice(null, 8)).toBeNull();
    expect(scalePrice(Number.NaN, 8)).toBeNull();
  });
});

describe('estimateFeeUsd', () => {
  const price = decideQiePrice({
    feed: feed({ answer: 100_000_000n }),
    dexUsd: 1,
    nowSeconds: NOW,
  }); // 1.00 USD per QIE
  if (!price.available) throw new Error('fixture');

  it('is gas × gas price × price, rounded up, in 6-decimal dollars', () => {
    // 1,000,000 gas × 100 gwei = 0.1 QIE = 0.10 USD
    const e = estimateFeeUsd({ gasUnits: 1_000_000n, gasPriceWei: 100_000_000_000n, price });
    expect(e.usdUnits).toBe(100_000n);
    expect(e.display).toBe('about 0.10 USD');
  });

  it('says "less than 0.01 USD" for a tiny fee and never rounds a real fee down to zero', () => {
    const e = estimateFeeUsd({ gasUnits: 150_000n, gasPriceWei: 1_000_000_000n, price });
    expect(e.usdUnits).toBe(150n); // 0.00015 QIE = 0.000150 USD
    expect(e.display).toBe('less than 0.01 USD');
    expect(estimateFeeUsd({ gasUnits: 1n, gasPriceWei: 1n, price }).usdUnits).toBe(1n); // rounded UP
  });

  it('uses the real mainnet price scale (8 decimals, 0.16169888)', () => {
    const real = decideQiePrice({ feed: feed(), dexUsd: 0.1617, nowSeconds: NOW });
    if (!real.available) throw new Error('fixture');
    // 1,000,000 gas × 100 gwei = 0.1 QIE × 0.16169888 = 0.016169888 USD → 16,169.888 → rounds up to 16,170 units
    const e = estimateFeeUsd({ gasUnits: 1_000_000n, gasPriceWei: 100_000_000_000n, price: real });
    expect(e.usdUnits).toBe(16_170n);
    expect(e.display).toBe('about 0.02 USD');
  });
});

describe('gasUnitsFor', () => {
  it('adds the approval, and a batch grows with its lines (200 lines fit the 11.0M measured)', () => {
    expect(gasUnitsFor('payout')).toBe(150_000n);
    expect(gasUnitsFor('payout', 1, false)).toBe(100_000n);
    expect(gasUnitsFor('batch', 25)).toBe(70_000n + 55_000n * 25n + 50_000n);
    expect(gasUnitsFor('batch', 200, false)).toBeGreaterThanOrEqual(11_017_705n);
  });
});

describe('batchGasLimit', () => {
  it('is the measured cost plus 25%, and stays under a node cap of 16,777,216 even for 200 lines', () => {
    expect(batchGasLimit(1)).toBe(((70_000n + 55_000n) * 125n) / 100n);
    expect(batchGasLimit(200)).toBe(13_837_500n);
    expect(batchGasLimit(200)).toBeLessThan(16_777_216n);
    expect(batchGasLimit(200)).toBeGreaterThan(11_017_705n); // the measured cost of 200 lines (PROGRESS_LOG, M1)
    expect(batchGasLimit(0)).toBe(batchGasLimit(1));
  });
});
