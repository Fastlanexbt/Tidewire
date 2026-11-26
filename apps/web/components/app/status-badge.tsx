import { Badge } from '@/components/ui/badge';
import type { BadgeTone } from '@/components/ui/badge';

/**
 * The single source of status colors and labels (DESIGN_SYSTEM §2 "Status colors"). Every screen that shows a
 * payment or invoice status goes through this component, so a status never looks different in two places.
 * PARTIALLY_PAID is reserved for H1 and is never shown (there is no partial-payment flow).
 */

export type PaymentStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'AWAITING_FUNDING'
  | 'SETTLING'
  | 'SETTLED_ON_CHAIN'
  | 'PAYOUT_PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'REFUNDED'
  | 'UNDER_REVIEW';

export type InvoiceStatus = 'DRAFT' | 'SENT' | 'VIEWED' | 'PAID' | 'OVERDUE' | 'CANCELLED';

interface Look {
  tone: BadgeTone;
  label: string;
  pulse?: boolean;
}

export const PAYMENT_STATUS_LOOK: Record<PaymentStatus, Look> = {
  DRAFT: { tone: 'neutral', label: 'Draft' },
  PENDING_APPROVAL: { tone: 'warning', label: 'Needs approval' },
  AWAITING_FUNDING: { tone: 'info', label: 'Awaiting payment' },
  SETTLING: { tone: 'info', label: 'Confirming on QIE', pulse: true },
  SETTLED_ON_CHAIN: { tone: 'success-outline', label: 'Confirmed on QIE' },
  PAYOUT_PROCESSING: { tone: 'info', label: 'Bank payout processing' },
  COMPLETED: { tone: 'success', label: 'Completed' },
  FAILED: { tone: 'danger', label: 'Failed' },
  CANCELLED: { tone: 'neutral', label: 'Cancelled' },
  EXPIRED: { tone: 'neutral', label: 'Expired' },
  REFUNDED: { tone: 'neutral', label: 'Refunded' },
  UNDER_REVIEW: { tone: 'warning', label: 'Under review' },
};

export const INVOICE_STATUS_LOOK: Record<InvoiceStatus, Look> = {
  DRAFT: { tone: 'neutral', label: 'Draft' },
  SENT: { tone: 'info', label: 'Sent' },
  VIEWED: { tone: 'info', label: 'Viewed' },
  PAID: { tone: 'success', label: 'Paid' },
  OVERDUE: { tone: 'danger', label: 'Overdue' },
  CANCELLED: { tone: 'neutral', label: 'Cancelled' },
};

export function StatusBadge(
  props: { kind?: 'payment'; status: PaymentStatus } | { kind: 'invoice'; status: InvoiceStatus },
) {
  const look =
    props.kind === 'invoice'
      ? INVOICE_STATUS_LOOK[props.status]
      : PAYMENT_STATUS_LOOK[props.status as PaymentStatus];
  return (
    <Badge tone={look.tone} pulse={look.pulse}>
      {look.label}
    </Badge>
  );
}
