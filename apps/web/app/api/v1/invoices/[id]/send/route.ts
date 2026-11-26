import { formatAmount } from '@tidewire/core/money';
import { sendInvoice, sendInvoiceBody } from '@tidewire/core';
import { decimalToBigInt } from '@tidewire/db';
import { sendInvoiceEmail } from '@tidewire/email';
import { handler } from '@/lib/api';
import { loadInvoiceView } from '@/lib/api/invoice-routes';
import { idParams } from '@/lib/api/params';
import { formatDateUtc } from '@/lib/format';

/**
 * POST /api/v1/invoices/{id}/send { message? }: DRAFT → SENT and an email with the payment link to the customer
 * (console transport in development). Sending again is a resend. The email carries the link only.
 */
export const POST = handler({
  name: 'invoices.send',
  auth: 'org',
  permission: 'invoices:manage',
  params: idParams,
  body: sendInvoiceBody,
  async run({ ctx, params, body, deps }) {
    const sent = await sendInvoice(ctx, params.id, body, deps.chainId);
    const { invoice, customer } = sent;
    if (customer.email) {
      await sendInvoiceEmail(deps.mailer, customer.email, {
        customerName: customer.name,
        organizationName: sent.organizationName,
        invoiceNumber: invoice.number,
        amountDisplay: `${formatAmount(decimalToBigInt(invoice.totalUnits))} USD`,
        dueDate: formatDateUtc(invoice.dueDate),
        payUrl: `${deps.appUrl.replace(/\/+$/, '')}/i/${invoice.publicId}`,
        message: sent.message,
      });
    }
    return { body: await loadInvoiceView(ctx, deps, params.id) };
  },
});
