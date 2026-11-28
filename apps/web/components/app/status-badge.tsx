import { Badge } from '@/components/ui/badge';
import type { BadgeIcon, BadgeTone } from '@/components/ui/badge';

/**
 * The single source of status colours, icons and labels (DESIGN_SYSTEM §2 "Status colors"). Every screen that shows a
 * payment or invoice status goes through this component, so a status never looks different in two places, and a
 * status is never colour alone: each one has a text label AND an icon. PARTIALLY_PAID is reserved for H1 and is never
 * shown (there is no partial-payment flow).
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

export interface StatusLook {
  tone: BadgeTone;
  label: string;
  icon: BadgeIcon;
  pulse?: boolean;
}

export const PAYMENT_STATUS_LOOK: Record<PaymentStatus, StatusLook> = {
  DRAFT: { tone: 'neutral', label: 'Draft', icon: 'dot' },
  PENDING_APPROVAL: { tone: 'warning', label: 'Needs approval', icon: 'alert' },
  AWAITING_FUNDING: { tone: 'info', label: 'Awaiting payment', icon: 'clock' },
  SETTLING: { tone: 'info', label: 'Confirming on QIE', icon: 'clock', pulse: true },
  SETTLED_ON_CHAIN: { tone: 'success-outline', label: 'Confirmed on QIE', icon: 'check' },
  PAYOUT_PROCESSING: { tone: 'info', label: 'Bank payout processing', icon: 'clock' },
  COMPLETED: { tone: 'success', label: 'Completed', icon: 'check' },
  FAILED: { tone: 'danger', label: 'Failed', icon: 'x' },
  CANCELLED: { tone: 'neutral', label: 'Cancelled', icon: 'ban' },
  EXPIRED: { tone: 'neutral', label: 'Expired', icon: 'clock' },
  REFUNDED: { tone: 'neutral', label: 'Refunded', icon: 'undo' },
  UNDER_REVIEW: { tone: 'warning', label: 'Under review', icon: 'alert' },
};

export const INVOICE_STATUS_LOOK: Record<InvoiceStatus, StatusLook> = {
  DRAFT: { tone: 'neutral', label: 'Draft', icon: 'dot' },
  SENT: { tone: 'info', label: 'Sent', icon: 'send' },
  VIEWED: { tone: 'info', label: 'Viewed', icon: 'dot' },
  PAID: { tone: 'success', label: 'Paid', icon: 'check' },
  OVERDUE: { tone: 'danger', label: 'Overdue', icon: 'alert' },
  CANCELLED: { tone: 'neutral', label: 'Cancelled', icon: 'ban' },
};

export function StatusBadge(
  props: { kind?: 'payment'; status: PaymentStatus } | { kind: 'invoice'; status: InvoiceStatus },
) {
  const look =
    props.kind === 'invoice'
      ? INVOICE_STATUS_LOOK[props.status]
      : PAYMENT_STATUS_LOOK[props.status as PaymentStatus];
  return (
    <Badge tone={look.tone} pulse={look.pulse} icon={look.icon}>
      {look.label}
    </Badge>
  );
}
