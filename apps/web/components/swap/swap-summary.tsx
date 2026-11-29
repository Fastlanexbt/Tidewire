import { formatAmount } from '@tidewire/core/money';
import type { SwapPlan } from '@tidewire/core'; // type only: nothing of the server package reaches the browser
import { InfoRow, RowList } from '@/components/app/list-rows';
import { Alert } from '@/components/ui/primitives';

/** The swap's plan as the server re-checked it (or why there is none). */
export type PlanAnswer = SwapPlan | { available: false; reason: 'not_configured'; message: string };
export type AvailablePlan = Extract<SwapPlan, { available: true }>;

const percent = (bps: number): string => `${formatAmount(BigInt(bps), 2, { minFraction: 2 })}%`;

/** An amount of an asset to a readable number of decimals (QIE to 4, a token to its own), cut down, never rounded up. */
export function show(units: bigint, decimals: number): string {
  const places = decimals > 6 ? 4 : decimals;
  const cut = decimals > places ? units / 10n ** BigInt(decimals - places) : units;
  return formatAmount(cut, places, { minFraction: Math.min(2, places) });
}

/** The pool's 0.3% fee on what is given, in the asset given ("0.003 QIE"); null when QIEDEX did not state the fee. */
export function poolFeeText(plan: AvailablePlan): string | null {
  if (plan.poolFeePct === null) return null;
  const bps = BigInt(Math.round(plan.poolFeePct * 100));
  const fee = (BigInt(plan.amountInUnits) * bps) / 10_000n;
  return `${show(fee, plan.from.decimals)} ${plan.from.symbol} (${plan.poolFeePct}%)`;
}

/**
 * The quote, drawn from plain values (no wallet, no network): what you pay, what you get, the least you can get, the fee, the
 * price impact and where the network fee comes from. Shown BEFORE anything is signed.
 */
export function SwapSummary({ plan }: { plan: AvailablePlan }) {
  const inUnits = BigInt(plan.amountInUnits);
  const outUnits = BigInt(plan.expectedOutUnits);
  const minUnits = BigInt(plan.minOutUnits);
  const fee = poolFeeText(plan);
  // The rate: how much of `to` one whole `from` buys, from the quote itself.
  const oneFrom = 10n ** BigInt(plan.from.decimals);
  const rate = inUnits > 0n ? (outUnits * oneFrom) / inUnits : 0n;
  return (
    <div aria-live="polite" className="space-y-3">
      <RowList label="The quote">
        <InfoRow label="You pay">
          <span className="t-amount">
            {show(inUnits, plan.from.decimals)} {plan.from.symbol}
          </span>
        </InfoRow>
        <InfoRow label="You get (estimate)">
          <span className="t-amount">
            {show(outUnits, plan.to.decimals)} {plan.to.symbol}
          </span>
        </InfoRow>
        <InfoRow label="Minimum you get">
          <span className="t-amount">
            {show(minUnits, plan.to.decimals)} {plan.to.symbol}
          </span>
        </InfoRow>
        <InfoRow label="Rate">
          <span className="t-amount">
            1 {plan.from.symbol} ≈ {show(rate, plan.to.decimals)} {plan.to.symbol}
          </span>
        </InfoRow>
        {fee ? (
          <InfoRow label="Pool fee">
            <span className="t-amount">{fee}</span>
          </InfoRow>
        ) : null}
        <InfoRow label="Price impact">{percent(plan.priceImpactBps)}</InfoRow>
        <InfoRow label="Slippage allowed">{percent(plan.slippageBps)}</InfoRow>
        <InfoRow label="Network fee">paid in QIE from your wallet</InfoRow>
      </RowList>
      <p className="text-caption text-text-muted">
        If the price moves against you by more than {percent(plan.slippageBps)} before the swap
        confirms, it is cancelled and you only pay the network fee.
        {plan.approval
          ? ` Swapping ${plan.from.symbol} needs two confirmations: an approval for exactly this amount, then the swap.`
          : ''}
      </p>
    </div>
  );
}

/** A plan that is not available, in words (the server's sentence, never a code). */
export function SwapBlocked({ plan }: { plan: Extract<PlanAnswer, { available: false }> }) {
  return <Alert tone="info">{plan.message}</Alert>;
}
