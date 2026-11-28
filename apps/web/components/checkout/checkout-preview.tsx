import { formatAmount } from '@tidewire/core/money';
import { FeeBreakdown } from '@/components/app/fee-breakdown';

/**
 * What a payer will see, drawn without any wallet code, for the payment-link dialog's live preview. It mirrors the
 * real checkout (title, description, amount, fee) but has no buttons that do anything: it is a picture, labelled as one.
 */
export function CheckoutPreview({
  organizationName,
  title,
  description,
  amountUnits,
  feeBps,
}: {
  organizationName: string;
  title: string;
  description: string;
  /** null while the amount typed so far is not a valid amount. */
  amountUnits: bigint | null;
  /** null when the network fee could not be read right now (the fee row is then left out, never invented). */
  feeBps: number | null;
}) {
  return (
    <div
      role="img"
      aria-label="Preview of the page your payer will see"
      className="space-y-3 rounded-card border border-border bg-surface-2 p-4"
    >
      <p className="text-caption text-text-muted">Payment to {organizationName}</p>
      <div>
        <p className="text-h3 font-semibold text-text">{title.trim() || 'Your link title'}</p>
        {description.trim() ? <p className="text-caption text-text-muted">{description}</p> : null}
        <p className="mt-2 text-h2 font-semibold text-text">
          <span className="t-amount">
            {amountUnits === null ? '0.00' : formatAmount(amountUnits)}
          </span>{' '}
          USD
        </p>
      </div>
      {amountUnits !== null && feeBps !== null ? (
        <FeeBreakdown
          kind="checkout"
          amountUnits={amountUnits}
          feeUnits={(amountUnits * BigInt(feeBps)) / 10_000n}
          feeBps={feeBps}
          netUnits={amountUnits}
        />
      ) : null}
      <div className="flex h-10 items-center justify-center rounded-button bg-brand-600 text-body font-semibold text-text-inverse opacity-60">
        Connect a wallet to pay
      </div>
    </div>
  );
}
