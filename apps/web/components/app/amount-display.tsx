import { formatAmount } from '@tidewire/core/money';

/**
 * AmountDisplay (DESIGN_SYSTEM §3): formats base units (bigint) with grouping and at least two decimals, in the
 * mono face with tabular digits, with a muted "USD" suffix. `direction` colors and signs incoming (+, green) and
 * outgoing (−) amounts; omit it for plain totals. Never pass a float: amounts are bigint all the way to here.
 */

const sizes = { xl: 't-amount-xl', lg: 't-amount-lg', md: 't-amount' } as const;

export function AmountDisplay({
  units,
  size = 'md',
  direction,
  suffix = true,
  className = '',
}: {
  units: bigint;
  size?: keyof typeof sizes;
  direction?: 'IN' | 'OUT';
  suffix?: boolean;
  className?: string;
}) {
  const color =
    direction === 'IN' ? 'text-success-600' : direction === 'OUT' ? 'text-text' : 'text-text';
  const sign = direction === 'IN' ? '+' : direction === 'OUT' ? '−' : '';
  return (
    <span className={`inline-flex items-baseline gap-1.5 ${className}`}>
      <span className={`${sizes[size]} ${color}`}>
        {sign}
        {formatAmount(units)}
      </span>
      {suffix ? (
        <span className="text-caption font-medium text-text-muted" aria-label="US dollars">
          USD
        </span>
      ) : null}
    </span>
  );
}
