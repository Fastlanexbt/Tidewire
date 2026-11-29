import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PlanView, SwapDone } from '@/components/checkout/pay-with-qie';
import type { Plan } from '@/components/checkout/pay-with-qie';
import { ToastProvider } from '@/components/ui/toast';

/** The quote and error states of the Swap page (and, with mode="checkout", of Pay with QIE), drawn from plain values. */

const WEI = 10n ** 18n;
const quote = (over: Partial<Extract<Plan, { available: true }>> = {}): Plan => ({
  available: true,
  tx: {
    to: '0x0000000000000000000000000000000000000001',
    data: '0x',
    valueWei: String(2n * WEI),
    chainId: 1990,
  },
  amountOutUnits: '10000000', // 10.00 QUSDC
  amountInWei: String(2n * WEI), // 2 QIE
  maxAmountInWei: String((2n * WEI * 101n) / 100n), // 2.02 QIE
  qieNeededWei: String((2n * WEI * 101n) / 100n + 5n * 10n ** 15n), // 2.025 QIE with the fee reserve
  priceImpactBps: 63,
  totalCostPct: 0.93,
  deadline: 4_000_000_000,
  ...over,
});
const view = (plan: Plan | null, over: Partial<React.ComponentProps<typeof PlanView>> = {}) =>
  renderToStaticMarkup(
    <PlanView
      plan={plan}
      loadError={null}
      mode="swap"
      shortfallUnits={10_000_000n}
      qieBalanceWei={5n * WEI}
      tokenSymbol="QUSDC"
      busy={null}
      failure={null}
      canSwap
      onSwap={() => undefined}
      {...over}
    />,
  );
/** The opening tag of the swap button, so attributes of other elements cannot be mistaken for its own. */
const swapButton = (html: string) =>
  /<button[^>]*data-testid="pay-with-qie-swap"[^>]*>/.exec(html)?.[0] ?? null;

describe('Swap: the quote', () => {
  it('shows what you get, what it costs, the rate, the most it can cost, the price impact and the pool fee', () => {
    const out = view(quote());
    expect(out).toContain('Swap QIE for QUSDC');
    expect(out).toContain('Buy exactly 10.00 QUSDC with QIE on QIEDEX');
    expect(out).toContain('exactly 10.00 QUSDC');
    expect(out).toContain('about 2.00 QIE');
    expect(out).toContain('1 QUSDC ≈ 0.20 QIE'); // 2 QIE for 10 QUSDC
    expect(out).toContain('2.02 QIE (anything unspent comes back)');
    expect(out).toContain('0.63%');
    expect(out).toContain('0.93%');
    expect(out).toContain('The QUSDC goes to your own wallet');
  });

  it('offers one button, named with the exact amount, enabled once a wallet can sign', () => {
    const out = view(quote());
    expect(out).toMatch(/data-testid="pay-with-qie-swap"[^>]*>Swap QIE for 10.00 QUSDC</);
    expect(swapButton(out)).not.toMatch(/\sdisabled=""/);
    expect(swapButton(view(quote(), { canSwap: false }))).toMatch(/\sdisabled=""/);
  });

  it('the rate rounds the cost up, never down', () => {
    // 2.0001 QIE for 10 QUSDC is 0.20001 QIE each; shown to 4 decimals it is 0.2001, not 0.2000.
    const out = view(quote({ amountInWei: String(2n * WEI + 10n ** 14n) }));
    expect(out).toContain('1 QUSDC ≈ 0.2001 QIE');
    // Exactly 0.2 stays 0.20.
    expect(view(quote())).toContain('1 QUSDC ≈ 0.20 QIE');
  });

  it('says it is looking while the quote is being fetched', () => {
    expect(view(null)).toContain('Looking for the best price in QIE…');
  });
});

describe('Swap: refusals and errors', () => {
  it('above 3% price impact: the Swap page says so and how much works, with no checkout wording', () => {
    const out = view({
      available: false,
      reason: 'price_impact',
      message:
        'Pay with QIE works for amounts up to about $23 right now. Pay in QUSDC for amounts this size.',
      maxUsdFor3PctImpact: 23.7,
    });
    expect(out).toContain(
      'A swap this size is too big for QIE liquidity right now: up to about $23 works. Try a smaller amount.',
    );
    expect(out).not.toContain('Pay in QUSDC');
    expect(out).not.toContain('Pay with QIE');
    expect(out).not.toContain('pay-with-qie-swap'); // no swap button
  });

  it('above 3% with no size guidance from QIEDEX', () => {
    const out = view({
      available: false,
      reason: 'price_impact',
      message: 'x',
      maxUsdFor3PctImpact: null,
    });
    expect(out).toContain(
      'A swap this size is too big for QIE liquidity right now. Try a smaller amount.',
    );
  });

  it('at checkout the server sentence is kept word for word', () => {
    const message =
      'Pay with QIE works for amounts up to about $23 right now because QIE liquidity is limited. Pay in QUSDC for amounts this size.';
    const out = view(
      { available: false, reason: 'price_impact', message, maxUsdFor3PctImpact: 23 },
      { mode: 'checkout' },
    );
    expect(out).toContain(message);
  });

  it('other refusals show the server message as it is (QUSDC not verified, QIEDEX down, a route Tidewire does not accept)', () => {
    for (const [reason, message] of [
      [
        'token_unverified',
        'We could not confirm QUSDC on QIEDEX, so Pay with QIE is off. Pay in QUSDC.',
      ],
      [
        'dex_unavailable',
        'QIEDEX is not available right now, so Pay with QIE is off. Pay in QUSDC.',
      ],
      [
        'unsupported_route',
        'QIEDEX answered with a swap Tidewire does not accept (another router). Pay in QUSDC.',
      ],
    ] as const) {
      expect(view({ available: false, reason, message }), reason).toContain(message);
    }
  });

  it('no QIEDEX on this network: plain words on the Swap page, nothing at all at checkout', () => {
    const none: Plan = { available: false, reason: 'not_configured', message: 'not configured' };
    expect(view(none)).toContain('Swapping is not available on this network.');
    expect(view(none, { mode: 'checkout' })).toBe('');
  });

  it('a quote that could not be fetched shows the error, not a blank', () => {
    expect(view(null, { loadError: 'Too many requests. Wait a minute and try again.' })).toContain(
      'Too many requests. Wait a minute and try again.',
    );
  });

  it('too little QIE: says how much the wallet has and needs, removes the swap button, links to QIEDEX', () => {
    const out = view(quote(), { qieBalanceWei: WEI / 2n });
    expect(out).toContain('You do not have enough QIE for this swap');
    expect(out).toContain('This wallet holds 0.50 QIE');
    expect(out).toContain('about 2.025 QIE in all');
    expect(out).toContain('https://dex.qie.digital');
    expect(out).not.toContain('pay-with-qie-swap');
  });

  it('while signing it says what to do; a rejected signature is information, a failed swap is a danger', () => {
    expect(view(quote(), { busy: 'sending' })).toContain('Confirm the swap in your wallet…');
    expect(view(quote(), { busy: 'confirming' })).toContain(
      'Waiting for the swap to be confirmed on QIE…',
    );
    const rejected = view(quote(), {
      failure: {
        kind: 'rejected',
        message: 'You cancelled the request in your wallet. Nothing was sent.',
      },
    });
    expect(rejected).toContain('You cancelled the request in your wallet. Nothing was sent.');
    expect(rejected).not.toContain('role="alert"');
    const failed = view(quote(), {
      failure: {
        kind: 'contract',
        message:
          'The swap did not go through. Nothing was spent except the network fee. Try again.',
      },
    });
    expect(failed).toContain('The swap did not go through.');
    expect(failed).toContain('role="alert"');
  });
});

describe('Swap: success', () => {
  const hash = `0x${'ab'.repeat(32)}`;
  const done = (mode?: 'swap' | 'checkout') =>
    renderToStaticMarkup(
      <ToastProvider>
        <SwapDone hash={hash} tokenSymbol="QUSDC" mode={mode} />
      </ToastProvider>,
    );

  it('confirms, says the balances are updated, and shows the Transaction ID with a copy button', () => {
    const out = done('swap');
    expect(out).toContain('Swapped.');
    expect(out).toContain('The QUSDC is in your wallet and your balances are updated.');
    expect(out).toContain('Transaction ID');
    expect(out).toContain('0xabab…abab');
    expect(out).toContain('Copy Transaction ID');
    // The "View on QIE Explorer" link appears on QIE Mainnet (the tests run on the local chain, which has no explorer);
    // history-ui.test.tsx checks the mainnet.qie.digital/tx/<hash> link itself.
  });

  it('at checkout it still tells the payer to press Pay', () => {
    expect(done()).toContain('Press Pay to finish.');
  });
});
