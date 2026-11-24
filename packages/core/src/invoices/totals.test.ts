import { describe, expect, it } from 'vitest';
import { parseAmount } from '../money';
import { computeInvoiceTotals } from './totals';

const usd = (s: string) => parseAmount(s);

describe('computeInvoiceTotals (PAYMENT_ENGINE.md §1.2)', () => {
  it('the J1 example: 2 line items, 7.5% tax', () => {
    const t = computeInvoiceTotals({
      lines: [
        { quantityMilli: 1500, unitPriceUnits: usd('100.00') }, // 1.5 h × 100.00 = 150.00
        { quantityMilli: 1000, unitPriceUnits: usd('250.00') },
      ],
      taxBps: 750,
    });
    expect(t.lineAmounts).toEqual([usd('150.00'), usd('250.00')]);
    expect(t.subtotalUnits).toBe(usd('400.00'));
    expect(t.taxUnits).toBe(usd('30.00')); // 400.00 × 7.5%
    expect(t.totalUnits).toBe(usd('430.00'));
  });

  it('applies the discount before tax', () => {
    const t = computeInvoiceTotals({
      lines: [{ quantityMilli: 1000, unitPriceUnits: usd('1000.00') }],
      discountUnits: usd('100.00'),
      taxBps: 1000,
    });
    expect(t.taxableUnits).toBe(usd('900.00'));
    expect(t.taxUnits).toBe(usd('90.00'));
    expect(t.totalUnits).toBe(usd('990.00'));
  });

  it('caps a discount larger than the subtotal at the subtotal (total never goes negative)', () => {
    const t = computeInvoiceTotals({
      lines: [{ quantityMilli: 1000, unitPriceUnits: usd('50.00') }],
      discountUnits: usd('999.00'),
      taxBps: 750,
    });
    expect(t.discountUnits).toBe(usd('50.00'));
    expect(t.taxableUnits).toBe(0n);
    expect(t.taxUnits).toBe(0n);
    expect(t.totalUnits).toBe(0n);
  });

  it('0% tax adds nothing', () => {
    const t = computeInvoiceTotals({
      lines: [{ quantityMilli: 2000, unitPriceUnits: usd('12.34') }],
    });
    expect(t.subtotalUnits).toBe(usd('24.68'));
    expect(t.taxUnits).toBe(0n);
    expect(t.totalUnits).toBe(usd('24.68'));
  });

  it('rounds each line half up, then sums the ROUNDED lines', () => {
    // 0.0005 × 0.000001 style cases: 3 units × 0.5 = 1.5 → 2 per line; two lines = 4, not 3.
    const t = computeInvoiceTotals({
      lines: [
        { quantityMilli: 500, unitPriceUnits: 3n },
        { quantityMilli: 500, unitPriceUnits: 3n },
      ],
    });
    expect(t.lineAmounts).toEqual([2n, 2n]);
    expect(t.subtotalUnits).toBe(4n);
  });

  it('rounds tax half up', () => {
    // 1 unit × 50% = 0.5 → rounds up to 1
    expect(
      computeInvoiceTotals({ lines: [{ quantityMilli: 1000, unitPriceUnits: 1n }], taxBps: 5000 })
        .taxUnits,
    ).toBe(1n);
    // 1 unit × 49.99% = 0.4999 → rounds down to 0
    expect(
      computeInvoiceTotals({ lines: [{ quantityMilli: 1000, unitPriceUnits: 1n }], taxBps: 4999 })
        .taxUnits,
    ).toBe(0n);
    // 3 units × 50% = 1.5 → 2
    expect(
      computeInvoiceTotals({ lines: [{ quantityMilli: 1000, unitPriceUnits: 3n }], taxBps: 5000 })
        .taxUnits,
    ).toBe(2n);
  });

  it('an invoice with no lines totals zero', () => {
    const t = computeInvoiceTotals({ lines: [], taxBps: 750 });
    expect(t.totalUnits).toBe(0n);
  });

  it('is exact for very large amounts', () => {
    const t = computeInvoiceTotals({
      lines: [{ quantityMilli: 1000, unitPriceUnits: 10n ** 24n }],
      taxBps: 750,
    });
    expect(t.subtotalUnits).toBe(10n ** 24n);
    expect(t.taxUnits).toBe((10n ** 24n * 750n + 5_000n) / 10_000n);
  });

  it('rejects negative or invalid inputs', () => {
    const line = { quantityMilli: 1000, unitPriceUnits: 1n };
    expect(() => computeInvoiceTotals({ lines: [line], discountUnits: -1n })).toThrow(RangeError);
    expect(() => computeInvoiceTotals({ lines: [line], taxBps: -1 })).toThrow(RangeError);
    expect(() => computeInvoiceTotals({ lines: [line], taxBps: 10_001 })).toThrow(RangeError);
    expect(() => computeInvoiceTotals({ lines: [line], taxBps: 7.5 })).toThrow(RangeError);
    expect(() =>
      computeInvoiceTotals({ lines: [{ quantityMilli: 1000, unitPriceUnits: -1n }] }),
    ).toThrow(RangeError);
    expect(() =>
      computeInvoiceTotals({ lines: [{ quantityMilli: -1, unitPriceUnits: 1n }] }),
    ).toThrow(RangeError);
  });
});
