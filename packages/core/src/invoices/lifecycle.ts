import type { Customer, Invoice } from '@tidewire/db';
import { writeAudit } from '../audit';
import { assert, orgIdOf, requireVerifiedEmail } from '../authz';
import type { Ctx } from '../context';
import { ConflictError, InvalidTransitionError, ValidationError } from '../errors';
import { transition } from '../payments/state-machine';
import { runInTransaction } from '../payments/tx';
import { orgClient } from '../tenant';
import type { SendInvoiceBody } from './schemas';
import { getInvoice } from './service';

/**
 * Sending and cancelling (API_SPECIFICATION §5). Sending moves a DRAFT to SENT and gives the caller what it needs to
 * email the customer (core never sends mail itself). Nothing is posted to the ledger on send: the ledger is cash
 * basis (ADR-007), so money is booked only when it settles. Sending again (resend) changes nothing but the email.
 */

export interface SentInvoice {
  invoice: Invoice;
  customer: Customer;
  organizationName: string;
  /** The text the person added to the email, if any. */
  message?: string;
}

/** The invoice can be paid only when the organization has a verified receiving wallet on this chain. */
async function requireReceivingWallet(ctx: Ctx, chainId: number): Promise<void> {
  const wallet = await orgClient(ctx, orgIdOf(ctx)).wallet.count({
    where: { chainId, isReceiving: true, verifiedAt: { not: null } },
  });
  if (wallet === 0) {
    throw new ValidationError(
      'Connect a receiving wallet before sending invoices: that is where customers pay you',
    );
  }
}

export async function sendInvoice(
  ctx: Ctx,
  id: string,
  input: SendInvoiceBody,
  chainId: number,
): Promise<SentInvoice> {
  assert(ctx, 'invoices:manage');
  requireVerifiedEmail(ctx);
  const current = await getInvoice(ctx, id);
  if (current.status === 'PAID' || current.status === 'CANCELLED') {
    throw new ConflictError(`A ${current.status.toLowerCase()} invoice cannot be sent`);
  }
  if (!current.customer.email) {
    throw new ValidationError('Add the customer’s email address to send this invoice');
  }
  await requireReceivingWallet(ctx, chainId);

  const organizationId = orgIdOf(ctx);
  const sent = await runInTransaction(ctx.db, async (tx) => {
    if (current.status === 'DRAFT') {
      // Only one request can win the DRAFT → SENT step.
      const moved = await tx.invoice.updateMany({
        where: { id, organizationId, status: 'DRAFT' },
        data: { status: 'SENT', sentAt: ctx.clock.now() },
      });
      if (moved.count === 0)
        throw new ConflictError('This invoice was just sent from somewhere else');
    }
    await writeAudit(tx, {
      organizationId,
      actor: ctx.actor,
      action: current.status === 'DRAFT' ? 'invoice.sent' : 'invoice.resent',
      targetType: 'Invoice',
      targetId: id,
    });
    return tx.invoice.findUniqueOrThrow({ where: { id } });
  });
  const org = await ctx.db.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true },
  });
  return {
    invoice: sent,
    customer: current.customer,
    organizationName: org.name,
    message: input.message,
  };
}

/**
 * Cancels an invoice that is not paid. Payments still waiting for the payer are cancelled with it (through the state
 * machine). A payer who already sent money for it is not stopped: that payment settles as usual and is flagged
 * "paid after cancel" for follow-up (PAYMENT_ENGINE.md §3.4).
 */
export async function cancelInvoice(ctx: Ctx, id: string): Promise<Invoice> {
  assert(ctx, 'invoices:manage');
  const current = await getInvoice(ctx, id);
  if (current.status === 'PAID') throw new ConflictError('A paid invoice cannot be cancelled');
  if (current.status === 'CANCELLED') return current;

  const organizationId = orgIdOf(ctx);
  const cancelled = await runInTransaction(ctx.db, async (tx) => {
    const moved = await tx.invoice.updateMany({
      where: { id, organizationId, status: { notIn: ['PAID', 'CANCELLED'] } },
      data: { status: 'CANCELLED', cancelledAt: ctx.clock.now() },
    });
    if (moved.count === 0)
      throw new ConflictError('This invoice just changed: reload and try again');
    await writeAudit(tx, {
      organizationId,
      actor: ctx.actor,
      action: 'invoice.cancelled',
      targetType: 'Invoice',
      targetId: id,
    });
    return tx.invoice.findUniqueOrThrow({ where: { id } });
  });

  for (const payment of current.payments) {
    if (payment.status !== 'AWAITING_FUNDING') continue;
    try {
      await transition(ctx, payment.id, 'cancel', { reason: 'invoice cancelled' });
    } catch (error) {
      if (!(error instanceof InvalidTransitionError)) throw error; // it just moved on (for example it was paid)
    }
  }
  return cancelled;
}
