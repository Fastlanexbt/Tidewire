import { describe, expect, it } from 'vitest';
import { estimateNetworkFee } from './network-fee';
import type { NetworkFeeDeps } from './network-fee';

const NOW = 1_795_700_000;
const fresh = { roundId: 1n, answer: 16_169_888n, decimals: 8, updatedAt: NOW - 120 };
const stale = { ...fresh, updatedAt: NOW - 7_200 };

const deps = (over: Partial<NetworkFeeDeps> = {}): NetworkFeeDeps => ({
  readFeed: async () => fresh,
  readDexPrice: async () => 0.1588,
  readGasPrice: async () => 100_000_000_000n, // 100 gwei
  nowSeconds: () => NOW,
  ...over,
});
const boom = async () => {
  throw new Error('execution reverted');
};

describe('estimateNetworkFee: source order oracle → QIEDEX → hidden', () => {
  it('(a) uses the oracle when it is fresh and agrees with QIEDEX, and says so', async () => {
    // payout: 100,000 + 50,000 approve = 150,000 gas × 100 gwei = 0.015 QIE × 0.16169888 = 0.00242… USD
    expect(await estimateNetworkFee(deps(), { chainId: 1990, action: 'payout' })).toEqual({
      available: true,
      usd: { units: '2426', display: 'less than 0.01 USD' },
      source: 'oracle',
      ageSeconds: 120,
    });
  });

  it('(b) a STALE oracle falls back to the QIEDEX price, labelled "qiedex"', async () => {
    const r = await estimateNetworkFee(deps({ readFeed: async () => stale }), {
      chainId: 1990,
      action: 'batch',
      lines: 200,
    });
    // 11,120,000 gas × 100 gwei = 1.112 QIE × 0.1588 (QIEDEX) = 0.17658 USD → "about 0.18 USD"
    expect(r).toMatchObject({
      available: true,
      source: 'qiedex',
      usd: { display: 'about 0.18 USD' },
    });
  });

  it('(b) an oracle that reverts or cannot be read also falls back to QIEDEX', async () => {
    const r = await estimateNetworkFee(deps({ readFeed: boom }), {
      chainId: 1990,
      action: 'payout',
    });
    expect(r).toMatchObject({ available: true, source: 'qiedex' });
  });

  it('(a) a fresh oracle is used on its own when QIEDEX cannot be read', async () => {
    const r = await estimateNetworkFee(deps({ readDexPrice: boom }), {
      chainId: 1990,
      action: 'payout',
    });
    expect(r).toMatchObject({ available: true, source: 'oracle' });
  });

  it('(c) hidden when both are fresh and more than 5% apart', async () => {
    expect(
      await estimateNetworkFee(deps({ readDexPrice: async () => 0.1 }), {
        chainId: 1990,
        action: 'payout',
      }),
    ).toEqual({
      available: false,
      reason: 'mismatch',
    });
  });

  it('(c) hidden only when neither source is available', async () => {
    const r = await estimateNetworkFee(deps({ readFeed: async () => stale, readDexPrice: boom }), {
      chainId: 1990,
      action: 'payout',
    });
    expect(r).toEqual({ available: false, reason: 'unavailable' });
    expect(
      await estimateNetworkFee(deps({ readFeed: boom, readDexPrice: async () => null }), {
        chainId: 1990,
        action: 'payout',
      }),
    ).toEqual({
      available: false,
      reason: 'unavailable',
    });
  });

  it('is hidden when the gas price cannot be read (no fee can be computed without it)', async () => {
    expect(
      await estimateNetworkFee(deps({ readGasPrice: boom }), { chainId: 1990, action: 'payout' }),
    ).toEqual({
      available: false,
      reason: 'unavailable',
    });
  });

  it('a batch costs more with more lines', async () => {
    const small = await estimateNetworkFee(deps(), { chainId: 1990, action: 'batch', lines: 1 });
    const big = await estimateNetworkFee(deps(), { chainId: 1990, action: 'batch', lines: 200 });
    if (!small.available || !big.available) throw new Error('expected estimates');
    expect(BigInt(big.usd.units)).toBeGreaterThan(BigInt(small.usd.units) * 50n);
    expect(big.usd.display).toBe('about 0.18 USD'); // 11,120,000 gas × 100 gwei × 0.16169888
  });

  it('has no estimate on the local chain: there is no price feed there', async () => {
    expect(await estimateNetworkFee(deps(), { chainId: 31337, action: 'payout' })).toEqual({
      available: false,
      reason: 'no_feed',
    });
  });
});
