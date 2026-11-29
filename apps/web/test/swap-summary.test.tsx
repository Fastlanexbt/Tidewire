import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { poolFeeText, show, SwapBlocked, SwapSummary } from '@/components/swap/swap-summary';
import type { AvailablePlan } from '@/components/swap/swap-summary';

/** The swap quote as the person sees it BEFORE signing: what they pay, the estimate, the minimum, the fee, the impact. */

const qieIn: AvailablePlan = {
  available: true,
  from: { id: 'QIE', symbol: 'QIE', decimals: 18, native: true },
  to: { id: 'QUSDC', symbol: 'QUSDC', decimals: 6, native: false },
  approval: null,
  tx: { to: '0x1', data: '0x', valueWei: '1000000000000000000', chainId: 1990 },
  amountInUnits: '1000000000000000000', // 1 QIE
  expectedOutUnits: '167919', // 0.167919 QUSDC
  minOutUnits: '167079',
  slippageBps: 50,
  priceImpactBps: 0,
  poolFeePct: 0.3,
  totalCostPct: 0.304,
  qieNeededWei: '1005000000000000000',
  deadline: 4_000_000_000,
  maxUsdFor3PctImpact: 130,
};
const tokenIn: AvailablePlan = {
  ...qieIn,
  from: { id: 'QUSDC', symbol: 'QUSDC', decimals: 6, native: false },
  to: { id: 'QIE', symbol: 'QIE', decimals: 18, native: true },
  approval: {
    tx: { to: '0x2', data: '0x', valueWei: '0', chainId: 1990 },
    spender: '0x1',
    amountUnits: '1000000',
  },
  tx: { to: '0x1', data: '0x', valueWei: '0', chainId: 1990 },
  amountInUnits: '1000000', // 1 QUSDC
  expectedOutUnits: '5918081986540884320',
  minOutUnits: '5888491576608179898',
  qieNeededWei: '5000000000000000',
};
const text = (node: React.ReactElement) =>
  renderToStaticMarkup(node)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

describe('the swap quote', () => {
  it('QIE to QUSDC shows what you pay, the estimate, the MINIMUM, the rate, the pool fee, the impact and the slippage', () => {
    const out = text(<SwapSummary plan={qieIn} />);
    expect(out).toContain('You pay 1.00 QIE');
    expect(out).toContain('You get (estimate) 0.167919 QUSDC');
    expect(out).toContain('Minimum you get 0.167079 QUSDC');
    expect(out).toContain('Rate 1 QIE ≈ 0.167919 QUSDC');
    expect(out).toContain('Pool fee 0.003 QIE (0.3%)');
    expect(out).toContain('Price impact 0.00%');
    expect(out).toContain('Slippage allowed 0.50%');
    expect(out).toContain('Network fee paid in QIE from your wallet');
    expect(out).not.toContain('two confirmations');
  });

  it('QUSDC to QIE says it takes two confirmations: an approval for exactly the amount, then the swap', () => {
    const out = text(<SwapSummary plan={tokenIn} />);
    expect(out).toContain('You pay 1.00 QUSDC');
    expect(out).toContain('You get (estimate) 5.918 QIE');
    expect(out).toContain('Minimum you get 5.8884 QIE');
    expect(out).toContain('an approval for exactly this amount, then the swap');
  });

  it('amounts are cut down, never rounded up (a minimum must never look higher than it is)', () => {
    expect(show(1_999_999_999_999_999_999n, 18)).toBe('1.9999');
    expect(show(1_999_999n, 6)).toBe('1.999999');
    expect(show(5_000_000_000_000_000n, 18)).toBe('0.005');
  });

  it('the pool fee is computed from the quote, and absent when QIEDEX did not state it', () => {
    expect(poolFeeText(qieIn)).toBe('0.003 QIE (0.3%)');
    expect(poolFeeText({ ...qieIn, poolFeePct: null })).toBeNull();
    expect(text(<SwapSummary plan={{ ...qieIn, poolFeePct: null }} />)).not.toContain('Pool fee');
  });

  it('a swap that cannot be offered is a calm sentence, never a code', () => {
    const out = text(
      <SwapBlocked
        plan={{
          available: false,
          reason: 'price_impact',
          message: 'A swap this size is too big for QIE liquidity right now. Try a smaller amount.',
        }}
      />,
    );
    expect(out).toContain('too big for QIE liquidity');
    expect(out).not.toContain('price_impact');
  });
});
