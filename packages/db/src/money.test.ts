import { describe, expect, it } from 'vitest';
import { MAX_UNITS, Prisma, bigIntToDecimal, decimalToBigInt } from './index';

describe('Decimal <-> bigint', () => {
  it('round-trips values far beyond 2^53 without losing a digit', () => {
    for (const n of [0n, 1n, 9_007_199_254_740_993n, 1_250_500_000n, 10n ** 30n + 1n, MAX_UNITS]) {
      expect(decimalToBigInt(bigIntToDecimal(n))).toBe(n);
    }
  });

  it('accepts decimal strings and bigints, and keeps a huge integer exact', () => {
    expect(decimalToBigInt('123456789012345678901234567890')).toBe(123456789012345678901234567890n);
    expect(decimalToBigInt(42n)).toBe(42n);
    expect(decimalToBigInt(new Prisma.Decimal('1000000'))).toBe(1_000_000n);
  });

  it('rejects fractions and non-finite values (money is whole base units)', () => {
    expect(() => decimalToBigInt('1.5')).toThrow(RangeError);
    expect(() => decimalToBigInt(new Prisma.Decimal('0.000001'))).toThrow(RangeError);
    expect(() => decimalToBigInt(new Prisma.Decimal(Infinity))).toThrow(RangeError);
  });

  it('rejects an amount that does not fit Decimal(78,0)', () => {
    expect(() => bigIntToDecimal(MAX_UNITS + 1n)).toThrow(RangeError);
    expect(() => bigIntToDecimal(-MAX_UNITS - 1n)).toThrow(RangeError);
  });

  it('handles negative values (for signed deltas)', () => {
    expect(decimalToBigInt(bigIntToDecimal(-5_000_000n))).toBe(-5_000_000n);
  });
});
