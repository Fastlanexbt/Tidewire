import { Prisma } from '@prisma/client';

/**
 * Money is stored as `Decimal(78,0)` holding integer base units (QUSDC: 1.00 USD = 1_000_000) and is
 * converted to `bigint` ONLY here (CLAUDE.md rule 1, DATABASE_SCHEMA.md header). Never go through
 * `number`: it silently loses precision above 2^53.
 */

/** The largest value a Decimal(78,0) column can hold. */
export const MAX_UNITS = 10n ** 78n - 1n;

/** Decimal (or decimal string / bigint) → bigint. Throws on fractions, NaN or infinity. */
export function decimalToBigInt(value: Prisma.Decimal | string | bigint): bigint {
  if (typeof value === 'bigint') return value;
  const d = typeof value === 'string' ? new Prisma.Decimal(value) : value;
  if (!d.isFinite() || !d.isInteger()) {
    throw new RangeError('Money must be a whole number of base units');
  }
  // toFixed(0) never uses exponent notation, so BigInt() parses it exactly.
  return BigInt(d.toFixed(0));
}

/** bigint → Decimal for a Decimal(78,0) column. Throws when it would not fit. */
export function bigIntToDecimal(units: bigint): Prisma.Decimal {
  if (units > MAX_UNITS || units < -MAX_UNITS) {
    throw new RangeError('Money amount does not fit in Decimal(78,0)');
  }
  return new Prisma.Decimal(units.toString());
}
