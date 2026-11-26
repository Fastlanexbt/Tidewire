import { computeInvoiceTotals, parseQuantityMilli } from '@tidewire/core/invoices';
import { parseAmount } from '@tidewire/core/money';
import { describe, expect, it } from 'vitest';
import { buildPreview } from './preview';
import type { DraftInvoice } from './preview';

const draft = (over: Partial<DraftInvoice> = {}): DraftInvoice => ({
  organizationName: 'Acme Studio',
  customer: { name: 'Nairobi Traders', email: 'pay@example.test', addressLine: '', taxId: '' },
  issueDate: '2026-11-26',
  dueDate: '2026-12-10',
  lines: [
    { key: 'a', description: 'Brand design', quantity: '1', unitPrice: '1000.00' },
    { key: 'b', description: 'Workshop days', quantity: '2.5', unitPrice: '80.10' },
  ],
  discount: '50.00',
  taxRate: '7.5',
  notes: '',
  footer: '',
  ...over,
});

describe('buildPreview: the editor shows exactly what the server will compute', () => {
  it('matches computeInvoiceTotals on the same inputs', () => {
    const preview = buildPreview(draft());
    const server = computeInvoiceTotals({
      lines: [
        { quantityMilli: parseQuantityMilli('1'), unitPriceUnits: parseAmount('1000.00') },
        { quantityMilli: parseQuantityMilli('2.5'), unitPriceUnits: parseAmount('80.10') },
      ],
      discountUnits: parseAmount('50.00'),
      taxBps: 750,
    });
    expect(preview.subtotal.units).toBe(server.subtotalUnits.toString());
    expect(preview.tax.units).toBe(server.taxUnits.toString());
    expect(preview.total.units).toBe(server.totalUnits.toString());
    expect(preview.lines.map((l) => l.amount.units)).toEqual(server.lineAmounts.map(String));
    expect(preview.taxRate).toBe('7.5');
    expect(preview.amountDue.units).toBe(preview.total.units);
  });

  it('treats text that is not a number yet as zero instead of throwing while the person types', () => {
    const preview = buildPreview(
      draft({
        lines: [{ key: 'a', description: 'x', quantity: '1.', unitPrice: '12.' }],
        discount: 'abc',
        taxRate: '1e3',
      }),
    );
    expect(preview.total.units).toBe('0');
    expect(preview.lines[0]?.unitPrice.units).toBe('0');
  });

  it('caps the discount at the subtotal, like the server', () => {
    const preview = buildPreview(draft({ discount: '999999.00', taxRate: '' }));
    expect(preview.total.units).toBe('0');
    expect(preview.discount.units).toBe(preview.subtotal.units);
  });
});
