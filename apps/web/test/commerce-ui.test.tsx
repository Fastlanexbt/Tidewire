import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FeeBreakdown } from '@/components/app/fee-breakdown';
import { Unavailable } from '@/components/checkout/unavailable';
import { InvoicePaper } from '@/components/commerce/invoice-paper';
import { buildPreview } from '@/components/invoices/preview';
import { PAPER } from '@/lib/paper-layout';

/** M7/M8 presentation: the paper, the payer's fee view and the "cannot pay" states (rendered, no browser). */

const paper = (over: { discount?: string; taxRate?: string } = {}) =>
  buildPreview({
    organizationName: 'Acme Studio',
    customer: { name: 'Nairobi Traders', email: 'pay@example.test', addressLine: '', taxId: '' },
    issueDate: '2026-11-26',
    dueDate: '2026-12-10',
    lines: [{ key: 'a', description: 'Brand design', quantity: '1', unitPrice: '1000.00' }],
    discount: over.discount ?? '',
    taxRate: over.taxRate ?? '',
    notes: 'Thanks!',
    footer: '',
  });

describe('InvoicePaper', () => {
  it('shows the words from the shared layout, the lines and the total', () => {
    const html = renderToStaticMarkup(<InvoicePaper paper={paper()} />);
    for (const word of [
      PAPER.title,
      PAPER.billedTo,
      PAPER.totals.total,
      PAPER.totals.due,
      PAPER.payNote,
    ]) {
      expect(html).toContain(word);
    }
    expect(html).toContain('Nairobi Traders');
    expect(html).toContain('1,000.00 USD');
    expect(html).toContain('Thanks!');
  });

  it('hides the discount and tax rows when they are zero, and shows them when they are not', () => {
    const plain = renderToStaticMarkup(<InvoicePaper paper={paper()} />);
    expect(plain).not.toContain(PAPER.totals.discount);
    expect(plain).not.toContain('Tax (');
    const full = renderToStaticMarkup(
      <InvoicePaper paper={paper({ discount: '100', taxRate: '8' })} />,
    );
    expect(full).toContain(PAPER.totals.discount);
    expect(full).toContain('Tax (8%)');
    expect(full).toContain('72.00'); // 8% of 900.00
  });

  it('has a labelled table with column headers (screen readers)', () => {
    const html = renderToStaticMarkup(<InvoicePaper paper={paper()} />);
    expect(html).toContain('<caption class="sr-only">Line items</caption>');
    expect(html).toContain('scope="col"');
  });
});

describe('FeeBreakdown for the customer (kind "checkout")', () => {
  it('says the fee is the merchant’s and the customer pays exactly the amount; never "You receive"', () => {
    const html = renderToStaticMarkup(
      <FeeBreakdown
        kind="checkout"
        amountUnits={1_188_000_000n}
        feeUnits={5_940_000n}
        feeBps={50}
        netUnits={1_188_000_000n}
      />,
    );
    expect(html).toContain('Tidewire fee (0.50%), paid by the merchant');
    expect(html).toContain('5.94 USD');
    expect(html).toContain('You pay');
    expect(html).not.toContain('You receive');
    expect(html).not.toContain('Estimated network fee'); // never invented
  });
});

describe('Unavailable', () => {
  it('says what it means for the payer’s money and links the receipt when there is one', () => {
    expect(renderToStaticMarkup(<Unavailable reason="expired" />)).toContain(
      'This link has expired',
    );
    expect(renderToStaticMarkup(<Unavailable reason="expired" />)).toContain(
      'Nothing has been taken from your wallet',
    );
    expect(renderToStaticMarkup(<Unavailable reason="paid" receiptHref="/r/abc" />)).toContain(
      'href="/r/abc"',
    );
    expect(renderToStaticMarkup(<Unavailable reason="cancelled" />)).toContain(
      'This invoice was cancelled',
    );
  });
});

describe('FeeBreakdown network-fee source caption', () => {
  const base = {
    kind: 'payout' as const,
    amountUnits: 1_000_000n,
    feeUnits: 0n,
    feeBps: 0,
    netUnits: 1_000_000n,
  };
  it('names the QIE Oracle or QIEDEX under the breakdown, and shows nothing without an estimate', () => {
    const oracle = renderToStaticMarkup(
      <FeeBreakdown {...base} networkFeeDisplay="about 0.01 USD" networkFeeSource="oracle" />,
    );
    expect(oracle).toContain('Estimated network fee');
    expect(oracle).toContain('Network fee price: QIE Oracle');
    const dex = renderToStaticMarkup(
      <FeeBreakdown {...base} networkFeeDisplay="about 0.01 USD" networkFeeSource="qiedex" />,
    );
    expect(dex).toContain('Network fee: price from QIEDEX');
    const none = renderToStaticMarkup(<FeeBreakdown {...base} />);
    expect(none).not.toContain('Estimated network fee');
    expect(none).not.toContain('QIEDEX');
    expect(none).not.toContain('QIE Oracle');
  });
});
