import { formatAmount } from '@tidewire/core/money';
import type {
  Intent,
  InvoiceDetail,
  InvoiceRow,
  InvoiceSummary,
  InvoiceWithItems,
  PublicPaymentStatus,
  Receipt,
} from '@tidewire/core';
import { formatQuantityMilli, formatTaxRateBps, invoiceState, linkState } from '@tidewire/core';
import { decimalToBigInt } from '@tidewire/db';
import type { Customer, PaymentLink } from '@tidewire/db';
import type { MoneyView } from './views';

/** API shapes for invoices, links and the public checkout. Money is always `{ units, display }` strings. */

const money = (units: bigint): MoneyView => ({
  units: units.toString(),
  display: formatAmount(units),
});

export interface CustomerView {
  id: string;
  name: string;
  email: string | null;
  country: string | null;
  type: Customer['type'];
  addressLine: string | null;
  taxId: string | null;
}

export const toCustomerView = (c: Customer): CustomerView => ({
  id: c.id,
  name: c.name,
  email: c.email,
  country: c.country,
  type: c.type,
  addressLine: c.addressLine,
  taxId: c.taxId,
});

export interface InvoiceListItemView {
  id: string;
  number: string;
  customer: { id: string; name: string; email: string | null };
  issueDate: Date;
  dueDate: Date;
  /** OVERDUE is shown as soon as the due date has passed, before the hourly job has run. */
  status: string;
  total: MoneyView;
  paid: MoneyView;
  outstanding: MoneyView;
  sentAt: Date | null;
  paidAt: Date | null;
  createdAt: Date;
}

export function toInvoiceListItem(invoice: InvoiceRow, now: Date): InvoiceListItemView {
  const total = decimalToBigInt(invoice.totalUnits);
  const paid = decimalToBigInt(invoice.paidUnits);
  return {
    id: invoice.id,
    number: invoice.number,
    customer: invoice.customer,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    status: invoiceState(invoice, now),
    total: money(total),
    paid: money(paid),
    outstanding: money(total - paid),
    sentAt: invoice.sentAt,
    paidAt: invoice.paidAt,
    createdAt: invoice.createdAt,
  };
}

export interface InvoiceSummaryView {
  outstanding: MoneyView;
  overdue: MoneyView;
  paidLast30Days: MoneyView;
}

export const toInvoiceSummary = (s: InvoiceSummary): InvoiceSummaryView => ({
  outstanding: money(s.outstandingUnits),
  overdue: money(s.overdueUnits),
  paidLast30Days: money(s.paidLast30DaysUnits),
});

export interface InvoiceLineView {
  description: string;
  quantity: string;
  unitPrice: MoneyView;
  amount: MoneyView;
}

/** The numbers and wording of an invoice, shared by the on-screen paper, the public page and the PDF. */
export interface InvoicePaperData {
  number: string;
  status: string;
  organizationName: string;
  customer: {
    name: string;
    email: string | null;
    addressLine: string | null;
    taxId: string | null;
  };
  issueDate: Date;
  dueDate: Date;
  lines: InvoiceLineView[];
  subtotal: MoneyView;
  discount: MoneyView;
  taxRate: string;
  tax: MoneyView;
  total: MoneyView;
  paid: MoneyView;
  amountDue: MoneyView;
  notes: string | null;
  footer: string | null;
}

export interface InvoiceDetailView extends InvoicePaperData {
  id: string;
  customerId: string;
  publicUrl: string | null;
  timeline: { label: string; at: Date }[];
  payments: {
    id: string;
    status: string;
    amount: MoneyView;
    txHash: string | null;
    createdAt: Date;
  }[];
}

export function toPaper(
  invoice: InvoiceWithItems,
  organizationName: string,
  now: Date,
): InvoicePaperData {
  const total = decimalToBigInt(invoice.totalUnits);
  const paid = decimalToBigInt(invoice.paidUnits);
  return {
    number: invoice.number,
    status: invoiceState(invoice, now),
    organizationName,
    customer: {
      name: invoice.customer.name,
      email: invoice.customer.email,
      addressLine: invoice.customer.addressLine,
      taxId: invoice.customer.taxId,
    },
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    lines: invoice.lineItems.map((l) => ({
      description: l.description,
      quantity: formatQuantityMilli(l.quantityMilli),
      unitPrice: money(decimalToBigInt(l.unitPriceUnits)),
      amount: money(decimalToBigInt(l.amountUnits)),
    })),
    subtotal: money(decimalToBigInt(invoice.subtotalUnits)),
    discount: money(decimalToBigInt(invoice.discountUnits)),
    taxRate: formatTaxRateBps(invoice.taxBps),
    tax: money(decimalToBigInt(invoice.taxUnits)),
    total: money(total),
    paid: money(paid),
    amountDue: money(total - paid > 0n ? total - paid : 0n),
    notes: invoice.notes,
    footer: invoice.footer,
  };
}

export function toInvoiceDetail(
  invoice: InvoiceDetail,
  organizationName: string,
  appUrl: string,
  now: Date,
): InvoiceDetailView {
  const timeline: { label: string; at: Date }[] = [{ label: 'Created', at: invoice.createdAt }];
  if (invoice.sentAt) timeline.push({ label: 'Sent to the customer', at: invoice.sentAt });
  if (invoice.firstViewedAt)
    timeline.push({ label: 'Opened by the customer', at: invoice.firstViewedAt });
  if (invoice.paidAt) timeline.push({ label: 'Paid', at: invoice.paidAt });
  if (invoice.cancelledAt) timeline.push({ label: 'Cancelled', at: invoice.cancelledAt });
  return {
    ...toPaper(invoice, organizationName, now),
    id: invoice.id,
    customerId: invoice.customerId,
    publicUrl:
      invoice.status === 'DRAFT' ? null : `${appUrl.replace(/\/+$/, '')}/i/${invoice.publicId}`,
    timeline,
    payments: invoice.payments.map((p) => ({
      id: p.id,
      status: p.status,
      amount: money(decimalToBigInt(p.amountUnits)),
      txHash: p.txHash,
      createdAt: p.createdAt,
    })),
  };
}

export interface LinkView {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  amount: MoneyView;
  singleUse: boolean;
  expiresAt: Date | null;
  status: string;
  paymentsCount: number;
  createdAt: Date;
  url: string;
}

export const toLinkView = (link: PaymentLink, appUrl: string, now: Date): LinkView => ({
  id: link.id,
  slug: link.slug,
  title: link.title,
  description: link.description,
  amount: money(decimalToBigInt(link.amountUnits)),
  singleUse: link.singleUse,
  expiresAt: link.expiresAt,
  status: linkState(link, now),
  paymentsCount: link.paymentsCount,
  createdAt: link.createdAt,
  url: `${appUrl.replace(/\/+$/, '')}/p/${link.slug}`,
});

// ── public ─────────────────────────────────────────────────────────────────────────────────────────

export interface IntentView {
  paymentId: string;
  ref: string;
  chainId: number;
  router: string;
  token: string;
  tokenSymbol: string;
  tokenDecimals: number;
  amount: MoneyView;
  fee: MoneyView;
  feeBps: number;
  merchantReceives: MoneyView;
  merchant: string;
  expiresAt: Date;
}

export const toIntentView = (i: Intent): IntentView => ({
  paymentId: i.paymentId,
  ref: i.ref,
  chainId: i.chainId,
  router: i.router,
  token: i.token,
  tokenSymbol: i.tokenSymbol,
  tokenDecimals: i.tokenDecimals,
  amount: money(i.amountUnits),
  fee: money(i.feeUnits),
  feeBps: i.feeBps,
  merchantReceives: money(i.merchantReceivesUnits),
  merchant: i.merchant,
  expiresAt: i.expiresAt,
});

export interface PublicPaymentView {
  paymentId: string;
  status: string;
  txHash: string | null;
  amount: MoneyView;
  tokenSymbol: string;
  chainId: number;
  failureCode: string | null;
  receiptUrl: string | null;
}

export const toPublicPaymentView = (s: PublicPaymentStatus): PublicPaymentView => ({
  paymentId: s.paymentId,
  status: s.status,
  txHash: s.txHash,
  amount: money(s.amountUnits),
  tokenSymbol: s.tokenSymbol,
  chainId: s.chainId,
  failureCode: s.failureCode,
  receiptUrl: s.status === 'COMPLETED' ? `/r/${s.paymentId}` : null,
});

export interface ReceiptView {
  paymentId: string;
  completedAt: Date;
  direction: 'IN' | 'OUT';
  organizationName: string;
  counterparty: string | null;
  reference: string | null;
  amount: MoneyView;
  fee: MoneyView;
  net: MoneyView;
  tokenSymbol: string;
  chainId: number;
  txHash: string;
  payerAddress: string | null;
  beneficiaryAddress: string;
}

export const toReceiptView = (r: Receipt): ReceiptView => ({
  paymentId: r.paymentId,
  completedAt: r.completedAt,
  direction: r.direction,
  organizationName: r.organizationName,
  counterparty: r.counterparty,
  reference: r.reference,
  amount: money(r.amountUnits),
  fee: money(r.feeUnits),
  net: money(r.netUnits),
  tokenSymbol: r.tokenSymbol,
  chainId: r.chainId,
  txHash: r.txHash,
  payerAddress: r.payerAddress,
  beneficiaryAddress: r.beneficiaryAddress,
});
