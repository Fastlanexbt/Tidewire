import { Card } from '@/components/ui/card';

export type UnavailableReason =
  'paid' | 'cancelled' | 'expired' | 'disabled' | 'no_wallet' | 'unreachable';

const COPY: Record<UnavailableReason, { title: string; body: string }> = {
  paid: { title: 'This has been paid', body: 'Nothing more is due. Thank you.' },
  cancelled: {
    title: 'This invoice was cancelled',
    body: 'Contact the sender if you think this is a mistake.',
  },
  expired: {
    title: 'This link has expired',
    body: 'Ask the sender for a new link. Nothing has been taken from your wallet.',
  },
  disabled: {
    title: 'This link is no longer active',
    body: 'Ask the sender for a new link. Nothing has been taken from your wallet.',
  },
  no_wallet: {
    title: 'This merchant cannot receive payments yet',
    body: 'Contact the sender. Nothing has been taken from your wallet.',
  },
  unreachable: {
    title: 'Payments are unavailable right now',
    body: 'We could not reach the QIE network. Try again in a minute. Nothing has been taken from your wallet.',
  },
};

/** The checkout card's "cannot pay" states: said plainly, with what it means for the person's money. */
export function Unavailable({
  reason,
  receiptHref,
}: {
  reason: UnavailableReason;
  receiptHref?: string;
}) {
  const copy = COPY[reason];
  return (
    <Card as="section" className="space-y-2 text-center">
      <h2 className="text-h2 font-semibold text-text">{copy.title}</h2>
      <p className="text-body text-text-muted">{copy.body}</p>
      {receiptHref ? (
        <a
          href={receiptHref}
          className="inline-block text-body font-medium text-brand-600 underline underline-offset-4"
        >
          View the receipt
        </a>
      ) : null}
    </Card>
  );
}
