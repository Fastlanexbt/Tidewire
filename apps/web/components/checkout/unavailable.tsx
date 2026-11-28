import { ButtonLink } from '@/components/ui/button-link';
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
  const paid = reason === 'paid';
  return (
    <Card as="section" className="flex flex-col items-center space-y-2 py-10 text-center">
      <span
        aria-hidden="true"
        className={`mb-2 flex size-12 items-center justify-center rounded-full ${
          paid ? 'bg-success-600 text-text-inverse' : 'bg-surface-2 text-text-muted'
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          className="size-6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={paid ? 'M5 12.5l4.5 4.5L19 7.5' : 'M12 8v5M12 16.5h.01'} />
        </svg>
      </span>
      <h2 className="text-[22px] font-semibold leading-7 tracking-[-0.02em] text-text">
        {copy.title}
      </h2>
      <p className="max-w-sm text-body-lg text-text-muted">{copy.body}</p>
      {receiptHref ? (
        <div className="pt-3">
          <ButtonLink href={receiptHref} variant="secondary">
            View the receipt
          </ButtonLink>
        </div>
      ) : null}
    </Card>
  );
}
