import { formatAmount } from '@tidewire/core/money';

/**
 * FeeBreakdown (DESIGN_SYSTEM §3): shown on EVERY confirmation, so nobody pays without seeing the fee.
 *   collection (an invoice or payment link): the fee comes out of what the merchant receives;
 *   payout (a payment you send): the fee is charged on top of what the recipient receives.
 * The caller supplies the numbers (computed with `quoteFee` from @tidewire/core); this only displays them.
 * The network fee row appears only when a real estimate is passed: it is never invented.
 */

/** 50 → "0.50%": whole-number math on basis points, no floating point. */
export function formatBps(bps: number): string {
  const whole = (bps - (bps % 100)) / 100;
  const fraction = String(bps % 100).padStart(2, '0');
  return `${whole}.${fraction}%`;
}

const usd = (units: bigint) => `${formatAmount(units)} USD`;

export function FeeBreakdown({
  kind,
  amountUnits,
  feeUnits,
  feeBps,
  netUnits,
  networkFeeDisplay,
  networkFeeSource,
}: {
  /**
   * `collection`: what the merchant receives (the fee comes out of the amount).
   * `payout`: what the sender pays (the fee is added on top).
   * `checkout`: the customer's view of a collection: they pay exactly the amount; the fee is the merchant's.
   */
  kind: 'collection' | 'payout' | 'checkout';
  amountUnits: bigint;
  feeUnits: bigint;
  feeBps: number;
  /** Collection: amount − fee (merchant receives). Payout: amount + fee (you pay). Checkout: the amount. */
  netUnits: bigint;
  /** For example "about 0.01 USD", from the QIE Oracle estimate. Leave out when there is no fresh estimate. */
  networkFeeDisplay?: string;
  /** Where the estimate's price came from; shown as a small caption under the breakdown. */
  networkFeeSource?: 'oracle' | 'qiedex';
}) {
  const feeLabel =
    kind === 'checkout'
      ? `Tidewire fee (${formatBps(feeBps)}), paid by the merchant`
      : `Tidewire fee (${formatBps(feeBps)})`;
  const caption =
    networkFeeDisplay && networkFeeSource
      ? networkFeeSource === 'oracle'
        ? 'Network fee price: QIE Oracle'
        : 'Network fee: price from QIEDEX'
      : null;
  return (
    <div>
      <dl className="space-y-2 rounded-card border border-border bg-surface-2 p-4 text-body">
        <Row label="Amount" value={usd(amountUnits)} />
        <Row label={feeLabel} value={usd(feeUnits)} />
        {networkFeeDisplay ? <Row label="Estimated network fee" value={networkFeeDisplay} /> : null}
        <Row
          strong
          divided
          label={kind === 'collection' ? 'You receive' : 'You pay'}
          value={usd(netUnits)}
        />
      </dl>
      {caption ? (
        <p data-testid="network-fee-source" className="mt-1.5 text-caption text-text-muted">
          {caption}
        </p>
      ) : null}
    </div>
  );
}

// A <dl> may only contain <div> groups of <dt>/<dd>, so the total's divider lives on its own row.
function Row({
  label,
  value,
  strong = false,
  divided = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
  divided?: boolean;
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 ${
        divided ? 'border-t border-border-strong pt-2' : ''
      }`}
    >
      <dt className={strong ? 'font-semibold text-text' : 'text-text-muted'}>{label}</dt>
      <dd
        className={`t-amount whitespace-nowrap ${strong ? 'font-semibold text-text' : 'text-text'}`}
      >
        {value}
      </dd>
    </div>
  );
}
