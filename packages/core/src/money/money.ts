/**
 * Money (PAYMENT_ENGINE.md §1). Amounts are `bigint` base units; QUSDC has 6 decimals (1.00 USD = 1_000_000).
 * Nothing here touches floating point: no parseFloat, Number(), Math.* or toFixed (ESLint enforces it in
 * this folder). This file has NO imports on purpose, so tests in other packages can load it directly.
 */

export type TokenSymbol = 'QUSDC';

export interface Money {
  units: bigint;
  token: TokenSymbol;
  decimals: 6;
}

export const QUSDC_DECIMALS = 6;
export const BPS_DENOMINATOR = 10_000n;

export class AmountParseError extends RangeError {
  constructor(message: string) {
    super(message);
    this.name = 'AmountParseError';
  }
}

function assertDecimals(decimals: number): void {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new RangeError('decimals must be an integer between 0 and 36');
  }
}

// A plain number ("1250.5") or one with correct thousands grouping ("1,250.5"). No sign, no exponent,
// no whitespace inside, no ".5" or "5." forms.
const AMOUNT_PATTERN = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?$/;

/**
 * "1,250.5" → 1_250_500_000n. Rejects empty input, negatives, exponents ("1e3"), more than `decimals`
 * decimal places, and malformed grouping.
 */
export function parseAmount(input: string, decimals = QUSDC_DECIMALS): bigint {
  assertDecimals(decimals);
  const text = input.trim();
  if (text === '') throw new AmountParseError('Enter an amount');
  const match = AMOUNT_PATTERN.exec(text);
  if (!match) throw new AmountParseError('Enter a valid amount, for example 1,250.50');
  const fraction = match[1] ?? '';
  if (fraction.length > decimals) {
    throw new AmountParseError(`At most ${decimals} decimal places are allowed`);
  }
  const whole = (text.split('.')[0] ?? '').replace(/,/g, '');
  return BigInt(whole + fraction.padEnd(decimals, '0'));
}

export interface FormatOptions {
  /** Minimum number of fraction digits to show (default 2). Extra trailing zeros are trimmed. */
  minFraction?: number;
}

/** 1_250_500_000n → "1,250.50". Negative amounts keep their sign. */
export function formatAmount(
  units: bigint,
  decimals = QUSDC_DECIMALS,
  opts: FormatOptions = {},
): string {
  assertDecimals(decimals);
  const minFraction = smaller(opts.minFraction ?? 2, decimals);
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const digits = abs.toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  let fraction = decimals === 0 ? '' : digits.slice(digits.length - decimals);
  while (fraction.length > minFraction && fraction.endsWith('0')) fraction = fraction.slice(0, -1);
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}${grouped}${fraction ? `.${fraction}` : ''}`;
}

/** Smaller of two integers (Math.min is banned in money code). */
function smaller(a: number, b: number): number {
  return a < b ? a : b;
}

function assertNonNegativeInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 0)
    throw new RangeError(`${name} must be a non-negative integer`);
}

/**
 * floor(units * bps / 10000). Mirrors the Solidity router EXACTLY (fees round down in the payer's
 * favour); a parity test compares it against the deployed contract's quoteCollection().
 */
export function mulBps(units: bigint, bps: number): bigint {
  assertNonNegativeInteger('bps', bps);
  if (bps > 10_000) throw new RangeError('bps cannot exceed 10000');
  if (units < 0n) throw new RangeError('units must be non-negative');
  return (units * BigInt(bps)) / BPS_DENOMINATOR;
}

/** units * milli / 1000, rounded half up (used for invoice line items: quantity is stored × 1000). */
export function mulMilli(units: bigint, milli: number): bigint {
  assertNonNegativeInteger('milli', milli);
  if (units < 0n) throw new RangeError('units must be non-negative');
  return (units * BigInt(milli) + 500n) / 1000n;
}

export function sum(values: readonly bigint[]): bigint {
  let total = 0n;
  for (const v of values) total += v;
  return total;
}
