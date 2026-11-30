import { formatAmount } from '@tidewire/core/money';

/**
 * How balances are written. One rule above all: a balance that is not zero is NEVER written as zero. Amounts are cut down (never
 * rounded up, so a balance never looks bigger than it is) to at most 6 decimals, and anything smaller than that is "<0.000001".
 */

const QIE_DECIMALS = 18;
const SHOWN_DECIMALS = 6;
const SMALLEST = `<0.${'0'.repeat(SHOWN_DECIMALS - 1)}1`;

/** `units` of an asset with `decimals`, cut down to `SHOWN_DECIMALS`, at least 2 decimals ("12.3456", "0.00", "0.000004"). */
export function formatAsset(units: bigint, decimals: number): string {
  if (units <= 0n) return formatAmount(0n, 2);
  const places = Math.min(decimals, SHOWN_DECIMALS);
  const cut = decimals > places ? units / 10n ** BigInt(decimals - places) : units;
  if (cut === 0n) return SMALLEST;
  return formatAmount(cut, places, { minFraction: Math.min(2, places) });
}

/** A dollar value: two decimals from $1 up (cut down), more below that so a few cents or less never reads as 0.00. */
export function formatUsd(units: bigint, decimals: number): string {
  if (units >= 10n ** BigInt(decimals))
    return formatAmount(units / 10n ** BigInt(decimals - 2), 2, { minFraction: 2 });
  return formatAsset(units, decimals);
}

export const formatQie = (wei: bigint): string => formatAsset(wei, QIE_DECIMALS);

export interface QiePriceView {
  /** USD per 1 QIE, scaled by 10^decimals. */
  answer: bigint;
  decimals: number;
}

/** The value of `wei` QIE in the token's units (QUSDC counts as one dollar), cut down. */
export function qieValueInUsdUnits(wei: bigint, price: QiePriceView, usdDecimals: number): bigint {
  const exponent = QIE_DECIMALS + price.decimals - usdDecimals;
  return exponent >= 0
    ? (wei * price.answer) / 10n ** BigInt(exponent)
    : wei * price.answer * 10n ** BigInt(-exponent);
}

export interface TotalFigure {
  kind: 'usd' | 'qie';
  /** The number shown (no unit). */
  display: string;
  /** Set when the dollar value could not be worked out: "USD value unavailable". */
  note: string | null;
}

/**
 * The total under "Total balance": QUSDC plus QIE at the QIEDEX/oracle price, in dollars. With no reliable price and some QIE in the
 * wallet the dollar total would be a lie, so the QIE amount is the figure and the note says the dollar value is unavailable.
 * (With no QIE the price does not matter: the total is the QUSDC alone.)
 */
export function totalFigure(input: {
  qieWei: bigint;
  tokenUnits: bigint | null;
  tokenDecimals: number;
  price: QiePriceView | null;
}): TotalFigure {
  const token = input.tokenUnits ?? 0n;
  if (input.qieWei === 0n || input.price !== null) {
    const qieUsd = input.price
      ? qieValueInUsdUnits(input.qieWei, input.price, input.tokenDecimals)
      : 0n;
    return { kind: 'usd', display: formatUsd(token + qieUsd, input.tokenDecimals), note: null };
  }
  return { kind: 'qie', display: formatQie(input.qieWei), note: 'USD value unavailable' };
}
