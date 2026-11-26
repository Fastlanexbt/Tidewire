import {
  computeInvoiceTotals,
  formatQuantityMilli,
  formatTaxRateBps,
  parseQuantityMilli,
  parseTaxRateBps,
} from '@tidewire/core/invoices';
import { formatAmount, parseAmount } from '@tidewire/core/money';
import type { InvoicePaperData } from '@/lib/api';

/**
 * The live preview of the invoice editor: the SAME totals function the server uses (`computeInvoiceTotals`), fed with
 * whatever is typed so far. Text that does not parse yet counts as zero in the preview; the server is the one that
 * refuses it with a message when the form is saved. The server recomputes everything, so this is display only.
 */

export interface DraftLine {
  key: string;
  description: string;
  quantity: string;
  unitPrice: string;
}

export interface DraftInvoice {
  organizationName: string;
  customer: { name: string; email: string; addressLine: string; taxId: string };
  issueDate: string;
  dueDate: string;
  lines: DraftLine[];
  discount: string;
  taxRate: string;
  notes: string;
  footer: string;
}

function attempt<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

const money = (units: bigint) => ({ units: units.toString(), display: formatAmount(units) });
const asDate = (iso: string) => {
  const date = new Date(`${iso}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? new Date(0) : date;
};

export function buildPreview(draft: DraftInvoice): InvoicePaperData {
  const parsed = draft.lines.map((line) => ({
    quantityMilli: attempt(() => parseQuantityMilli(line.quantity), 0),
    unitPriceUnits: attempt(() => parseAmount(line.unitPrice), 0n),
  }));
  const taxBps = attempt(() => parseTaxRateBps(draft.taxRate), 0);
  const totals = computeInvoiceTotals({
    lines: parsed,
    discountUnits: attempt(() => parseAmount(draft.discount === '' ? '0' : draft.discount), 0n),
    taxBps,
  });
  return {
    number: 'Preview',
    status: 'DRAFT',
    organizationName: draft.organizationName,
    customer: {
      name: draft.customer.name,
      email: draft.customer.email || null,
      addressLine: draft.customer.addressLine || null,
      taxId: draft.customer.taxId || null,
    },
    issueDate: asDate(draft.issueDate),
    dueDate: asDate(draft.dueDate),
    lines: draft.lines.map((line, i) => ({
      description: line.description,
      quantity: parsed[i]?.quantityMilli
        ? formatQuantityMilli(parsed[i].quantityMilli)
        : line.quantity,
      unitPrice: money(parsed[i]?.unitPriceUnits ?? 0n),
      amount: money(totals.lineAmounts[i] ?? 0n),
    })),
    subtotal: money(totals.subtotalUnits),
    discount: money(totals.discountUnits),
    taxRate: formatTaxRateBps(taxBps),
    tax: money(totals.taxUnits),
    total: money(totals.totalUnits),
    paid: money(0n),
    amountDue: money(totals.totalUnits),
    notes: draft.notes || null,
    footer: draft.footer || null,
  };
}
