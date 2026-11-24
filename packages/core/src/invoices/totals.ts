import { mulMilli, sum } from '../money';

/**
 * Invoice totals (PAYMENT_ENGINE.md §1.2). Recomputed server-side on every save; client values are display-only.
 *
 *   lineAmount_i = roundHalfUp(quantityMilli_i * unitPrice_i / 1000)
 *   subtotal     = Σ lineAmount_i
 *   discount     = min(discountUnits, subtotal)      (absolute amount, not a percentage)
 *   taxable      = subtotal − discount
 *   tax          = roundHalfUp(taxable * taxBps / 10000)
 *   total        = taxable + tax
 */
export interface LineItemInput {
  /** Quantity × 1000, so 1.5 hours is 1500. */
  quantityMilli: number;
  unitPriceUnits: bigint;
}

export interface InvoiceTotalsInput {
  lines: readonly LineItemInput[];
  /** Absolute discount in base units. */
  discountUnits?: bigint;
  /** Tax rate in basis points: 750 = 7.50%. */
  taxBps?: number;
}

export interface InvoiceTotals {
  lineAmounts: bigint[];
  subtotalUnits: bigint;
  discountUnits: bigint;
  taxableUnits: bigint;
  taxUnits: bigint;
  totalUnits: bigint;
}

export function computeInvoiceTotals(input: InvoiceTotalsInput): InvoiceTotals {
  const discountRequested = input.discountUnits ?? 0n;
  const taxBps = input.taxBps ?? 0;
  if (discountRequested < 0n) throw new RangeError('discount cannot be negative');
  if (!Number.isInteger(taxBps) || taxBps < 0 || taxBps > 10_000) {
    throw new RangeError('taxBps must be an integer between 0 and 10000');
  }

  const lineAmounts = input.lines.map((line) => {
    if (line.unitPriceUnits < 0n) throw new RangeError('unit price cannot be negative');
    return mulMilli(line.unitPriceUnits, line.quantityMilli);
  });
  const subtotalUnits = sum(lineAmounts);
  const discountUnits = discountRequested < subtotalUnits ? discountRequested : subtotalUnits;
  const taxableUnits = subtotalUnits - discountUnits;
  // round half up on a basis-point multiplication: (x * bps + 5000) / 10000
  const taxUnits = (taxableUnits * BigInt(taxBps) + 5_000n) / 10_000n;
  return {
    lineAmounts,
    subtotalUnits,
    discountUnits,
    taxableUnits,
    taxUnits,
    totalUnits: taxableUnits + taxUnits,
  };
}
