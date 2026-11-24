import { describe, expect, it } from 'vitest';
import { AmountParseError, formatAmount, mulBps, mulMilli, parseAmount, sum } from './index';

describe('parseAmount', () => {
  it.each([
    ['1', 1_000_000n],
    ['1.5', 1_500_000n],
    ['1,250.5', 1_250_500_000n],
    ['1,250.50', 1_250_500_000n],
    ['0.000001', 1n],
    ['0', 0n],
    ['1000000', 1_000_000_000_000n],
    ['12,345,678.901234', 12_345_678_901_234n],
    ['  7.25  ', 7_250_000n],
  ])('parses %s', (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it.each([
    ['', 'empty'],
    ['   ', 'blank'],
    ['-1', 'negative'],
    ['+1', 'explicit plus'],
    ['1e3', 'exponent'],
    ['1E3', 'exponent'],
    ['1.0000001', 'too many decimals'],
    ['1,2,3', 'bad grouping'],
    ['1,25', 'bad grouping'],
    ['12,34.5', 'bad grouping'],
    ['.5', 'no leading digit'],
    ['5.', 'no fraction digits'],
    ['1 000', 'inner space'],
    ['abc', 'not a number'],
    ['0x10', 'hex'],
    ['1.2.3', 'two points'],
    ['NaN', 'NaN'],
    ['Infinity', 'infinity'],
  ])('rejects %j (%s)', (input) => {
    expect(() => parseAmount(input)).toThrow(AmountParseError);
  });

  it('respects a custom number of decimals', () => {
    expect(parseAmount('1.23', 2)).toBe(123n);
    expect(() => parseAmount('1.234', 2)).toThrow(AmountParseError);
    expect(parseAmount('5', 0)).toBe(5n);
    expect(() => parseAmount('5.1', 0)).toThrow(AmountParseError);
  });

  it('parses amounts beyond the safe-integer range exactly', () => {
    expect(parseAmount('9,007,199,254,740,993.000001')).toBe(9_007_199_254_740_993_000_001n);
  });
});

describe('formatAmount', () => {
  it.each([
    [1_250_500_000n, '1,250.50'],
    [1_000_000n, '1.00'],
    [0n, '0.00'],
    [1n, '0.000001'],
    [1_250_500_001n, '1,250.500001'],
    [999_999n, '0.999999'],
    [1_000_000_000_000n, '1,000,000.00'],
    [-5_000_000n, '-5.00'],
    [-1n, '-0.000001'],
  ])('formats %s as %s', (units, expected) => {
    expect(formatAmount(units)).toBe(expected);
  });

  it('honours minFraction and custom decimals', () => {
    expect(formatAmount(1_500_000n, 6, { minFraction: 0 })).toBe('1.5');
    expect(formatAmount(1_000_000n, 6, { minFraction: 0 })).toBe('1');
    expect(formatAmount(1_000_000n, 6, { minFraction: 4 })).toBe('1.0000');
    expect(formatAmount(12_345n, 2)).toBe('123.45');
    expect(formatAmount(7n, 0)).toBe('7');
  });

  it('round-trips with parseAmount', () => {
    for (const units of [0n, 1n, 999_999n, 1_250_500_000n, 123_456_789_012_345_678n]) {
      expect(parseAmount(formatAmount(units))).toBe(units);
    }
  });
});

describe('mulBps (fee math: floor, like the contract)', () => {
  it('floors', () => {
    expect(mulBps(1_250_500_000n, 50)).toBe(6_252_500n); // exactly 0.50%
    expect(mulBps(199n, 50)).toBe(0n); // 0.995 floors to 0
    expect(mulBps(200n, 50)).toBe(1n);
    expect(mulBps(10_001n, 1)).toBe(1n);
    expect(mulBps(9_999n, 1)).toBe(0n);
  });

  it('handles the boundaries', () => {
    expect(mulBps(123_456n, 0)).toBe(0n);
    expect(mulBps(123_456n, 10_000)).toBe(123_456n);
    expect(mulBps(0n, 50)).toBe(0n);
  });

  it('is exact for huge amounts (no floating point anywhere)', () => {
    const big = 10n ** 30n + 7n;
    expect(mulBps(big, 50)).toBe((big * 50n) / 10_000n);
  });

  it('rejects invalid input', () => {
    expect(() => mulBps(1n, -1)).toThrow(RangeError);
    expect(() => mulBps(1n, 10_001)).toThrow(RangeError);
    expect(() => mulBps(1n, 0.5)).toThrow(RangeError);
    expect(() => mulBps(-1n, 50)).toThrow(RangeError);
  });
});

describe('mulMilli (round half up)', () => {
  it('rounds half up', () => {
    expect(mulMilli(100_000_000n, 1500)).toBe(150_000_000n); // 1.5 × 100.00
    expect(mulMilli(1n, 500)).toBe(1n); // 0.5 rounds up
    expect(mulMilli(1n, 499)).toBe(0n);
    expect(mulMilli(3n, 500)).toBe(2n); // 1.5 rounds up
    expect(mulMilli(5n, 100)).toBe(1n); // 0.5 rounds up
    expect(mulMilli(4n, 100)).toBe(0n); // 0.4 rounds down
  });

  it('rejects invalid input', () => {
    expect(() => mulMilli(1n, -1)).toThrow(RangeError);
    expect(() => mulMilli(1n, 1.5)).toThrow(RangeError);
    expect(() => mulMilli(-1n, 1000)).toThrow(RangeError);
  });
});

describe('sum', () => {
  it('adds bigints', () => {
    expect(sum([])).toBe(0n);
    expect(sum([1n, 2n, 3n])).toBe(6n);
    expect(sum([10n ** 20n, 1n])).toBe(10n ** 20n + 1n);
  });
});
