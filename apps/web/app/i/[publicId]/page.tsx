import { findPublicInvoice, markInvoiceViewed } from '@tidewire/core';
import { decimalToBigInt } from '@tidewire/db';
import type { Metadata } from 'next';
import { StatusBadge } from '@/components/app/status-badge';
import type { InvoiceStatus } from '@/components/app/status-badge';
import { CheckoutFrame } from '@/components/checkout/checkout-frame';
import { CheckoutPay } from '@/components/checkout/checkout-pay';
import { Unavailable } from '@/components/checkout/unavailable';
import { InvoicePaper } from '@/components/commerce/invoice-paper';
import { toPaper } from '@/lib/api/commerce-views';
import { formatDateUtc } from '@/lib/format';
import {
  checkoutConfig,
  isMemberOf,
  merchantAddressFor,
  orNotFound,
  publicPage,
} from '@/lib/server/public-checkout';

export const metadata: Metadata = { title: 'Pay invoice', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** /i/{publicId}: the customer's page for one invoice: the invoice as paper and the shared checkout card. */
export default async function PublicInvoicePage({
  params,
}: {
  params: Promise<{ publicId: string }>;
}) {
  const { publicId } = await params;
  const { deps, requestHeaders } = await publicPage();
  const { invoice, org } = await orNotFound(() => findPublicInvoice(deps.db, publicId));
  const now = deps.clock.now();

  // The first view by someone who is not a member of the sending organization: SENT → VIEWED.
  if (
    invoice.status === 'SENT' &&
    !(await isMemberOf(deps, requestHeaders, invoice.organizationId))
  ) {
    await markInvoiceViewed(deps.db, publicId, now);
  }

  const paper = toPaper(invoice, org.name, now);
  const due = decimalToBigInt(invoice.totalUnits) - decimalToBigInt(invoice.paidUnits);
  const config = await checkoutConfig(deps);
  const merchantAddress = await merchantAddressFor(deps, invoice.organizationId);
  const paidPayment =
    invoice.status === 'PAID'
      ? await deps.db.payment.findFirst({
          where: { invoiceId: invoice.id, status: 'COMPLETED' },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        })
      : null;

  return (
    <CheckoutFrame organizationName={org.name} logoUrl={org.logoUrl} wide>
      <section aria-labelledby="amount-due" className="space-y-1">
        <p className="t-eyebrow flex flex-wrap items-center gap-x-3 gap-y-2 text-text-muted">
          <span>
            Invoice {invoice.number} · due {formatDateUtc(invoice.dueDate)}
          </span>
          <StatusBadge kind="invoice" status={paper.status as InvoiceStatus} />
        </p>
        <h1
          id="amount-due"
          className="text-[clamp(36px,6vw,52px)] font-semibold leading-none tracking-[-0.04em] text-text"
        >
          <span className="t-amount">{paper.amountDue.display}</span> USD
        </h1>
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-start">
        <div className="lg:order-2">
          {invoice.status === 'PAID' ? (
            <Unavailable
              reason="paid"
              receiptHref={paidPayment ? `/r/${paidPayment.id}` : undefined}
            />
          ) : invoice.status === 'CANCELLED' ? (
            <Unavailable reason="cancelled" />
          ) : !config ? (
            <Unavailable reason="unreachable" />
          ) : (
            <CheckoutPay
              target={{ kind: 'invoice', publicId }}
              quote={{ ...config, amountUnits: due.toString(), merchantAddress }}
              organizationName={org.name}
            />
          )}
        </div>
        <div className="lg:order-1">
          <InvoicePaper paper={paper} logoUrl={org.logoUrl} />
          <p className="mt-3 text-center">
            <a
              href={`/api/v1/public/invoices/${publicId}/pdf`}
              className="text-body font-medium text-brand-600 underline underline-offset-4"
            >
              Download PDF
            </a>
          </p>
        </div>
      </div>
    </CheckoutFrame>
  );
}
