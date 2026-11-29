import { describe, expect, it } from 'vitest';
import { mulBps } from './money';
import { maxSendableUnits } from './sendable';

describe('maxSendableUnits', () => {
  it('with no fee it is the whole balance', () => {
    expect(maxSendableUnits(123_456_789n, 0)).toBe(123_456_789n);
    expect(maxSendableUnits(1n, 0)).toBe(1n);
  });

  it('is zero for an empty balance', () => {
    expect(maxSendableUnits(0n, 25)).toBe(0n);
    expect(maxSendableUnits(-5n, 25)).toBe(0n);
  });

  it('known cases at 25 bps (0.25%), worked by hand', () => {
    // 100.000000 QUSDC at 0.25%: a = 99.750624 has fee floor(249,376.56) = 249,376 units, and 99,750,624 + 249,376 = 100,000,000
    // exactly. One more unit (99,750,625) has fee 249,376 and totals 100,000,001, which does not fit.
    const max = maxSendableUnits(100_000_000n, 25);
    expect(max).toBe(99_750_624n);
    expect(mulBps(max, 25)).toBe(249_376n);
    expect(max + mulBps(max, 25)).toBe(100_000_000n);
    expect(max + 1n + mulBps(max + 1n, 25)).toBe(100_000_001n);
  });

  it('is the exact maximum for many balances and fees: it fits, and one more unit would not', () => {
    for (const bps of [0, 1, 25, 50, 100, 333, 10_000]) {
      for (const balance of [
        1n,
        2n,
        3n,
        99n,
        100n,
        101n,
        9_999n,
        10_000n,
        10_001n,
        1_000_000n,
        123_456_789n,
        999_999_999_999n,
      ]) {
        const max = maxSendableUnits(balance, bps);
        expect(max + mulBps(max, bps), `fits ${balance} @${bps}`).toBeLessThanOrEqual(balance);
        expect(max + 1n + mulBps(max + 1n, bps), `maximal ${balance} @${bps}`).toBeGreaterThan(
          balance,
        );
      }
    }
  });
});
