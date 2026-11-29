'use client';

import { formatAmount } from '@tidewire/core/money';
import { useEffect, useState } from 'react';
import { useAccount } from 'wagmi';
import { PayWithQie } from '@/components/checkout/pay-with-qie';
import { usePayerBalances } from '@/components/checkout/use-balances';
import { Card } from '@/components/ui/card';
import { MoneyInput } from '@/components/ui/money-input';
import { Button } from '@/components/ui/primitives';
import { WalletConnectButton } from '@/components/wallet/wallet-connect-button';

/** QIE in wei to 4 decimals, rounded down: "31.6796". */
const qie = (wei: bigint): string => formatAmount(wei / 10n ** 14n, 4, { minFraction: 2 });

const QUOTE_DELAY_MS = 700;

/**
 * /swap (Individual): "I want X QUSDC". The QIEDEX integration behind Pay with QIE at checkout can quote only an EXACT OUTPUT
 * (buy exactly this much QUSDC with native QIE, to the person's own wallet), so the page is built around that: type the QUSDC
 * you want and see the QIE it costs, the rate and the price impact before signing. It is the same component, the same server
 * checks (QUSDC verified on QIEDEX, expected router, your own wallet as the destination) and the same 3% price-impact limit as
 * checkout. Native QIE needs no approval, so it is one transaction. Balances refresh after the swap.
 */
export function SwapCard({
  tokenAddress,
  tokenSymbol,
}: {
  tokenAddress: string;
  tokenSymbol: string;
}) {
  const { address, status } = useAccount();
  const { balances, refresh } = usePayerBalances(address, tokenAddress);
  const [amountText, setAmountText] = useState('');
  const [typed, setTyped] = useState<bigint | null>(null);
  // The quote is asked for a moment after the person stops typing (it is a request to QIEDEX, and is rate limited).
  const [want, setWant] = useState<bigint | null>(null);
  const [round, setRound] = useState(0);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setWant(typed), typed === null ? 0 : QUOTE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const connected = status === 'connected' && address !== undefined;
  return (
    <div className="mx-auto max-w-md space-y-6">
      <dl aria-label="Your balances" className="grid grid-cols-2 gap-3">
        <Tile
          label={tokenSymbol}
          value={balances ? formatAmount(balances.qusdc) : null}
          connected={connected}
        />
        <Tile label="QIE" value={balances ? qie(balances.qie) : null} connected={connected} />
      </dl>

      <Card>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 text-body">
            <div className="rounded-card border border-border bg-surface-2 p-3">
              <p className="t-eyebrow text-text-muted">You pay</p>
              <p className="mt-1 font-semibold text-text">QIE</p>
            </div>
            <div className="rounded-card border border-border bg-surface-2 p-3">
              <p className="t-eyebrow text-text-muted">You get</p>
              <p className="mt-1 font-semibold text-text">{tokenSymbol}</p>
            </div>
          </div>
          <p className="text-caption text-text-muted">
            Swaps here buy {tokenSymbol} with QIE. Swapping {tokenSymbol} back to QIE is not offered
            on this page.
          </p>

          <MoneyInput
            label={`I want (${tokenSymbol})`}
            value={amountText}
            disabled={done}
            onChange={(text, units) => {
              setAmountText(text);
              setTyped(units);
            }}
            hint="How much you want in your wallet. You see the QIE it costs before you sign."
          />

          {!connected ? (
            <div className="space-y-2">
              <p className="text-body text-text-muted">
                Connect your wallet to get a price and swap.
              </p>
              <WalletConnectButton
                action={{ label: (name) => `Connect ${name}`, run: async () => undefined }}
              />
            </div>
          ) : want !== null ? (
            <PayWithQie
              key={`${want}:${round}`}
              mode="swap"
              account={address}
              shortfallUnits={want}
              qieBalanceWei={balances?.qie ?? 0n}
              tokenSymbol={tokenSymbol}
              onSwapped={() => {
                setDone(true);
                refresh();
              }}
            />
          ) : null}

          {done ? (
            <Button
              full
              variant="secondary"
              onClick={() => {
                setDone(false);
                setAmountText('');
                setTyped(null);
                setWant(null);
                setRound((r) => r + 1);
                refresh();
              }}
            >
              Swap again
            </Button>
          ) : null}

          <p className="text-caption text-text-muted">
            QIE liquidity is limited: one swap can be about $130 to $140 at most, and a swap above
            3% price impact is refused. Keep a little QIE for network fees.
          </p>
        </div>
      </Card>
    </div>
  );
}

function Tile({
  label,
  value,
  connected,
}: {
  label: string;
  value: string | null;
  connected: boolean;
}) {
  return (
    <div className="min-w-0 rounded-card border border-border bg-surface p-4">
      <dt className="t-eyebrow text-text-muted">{label}</dt>
      <dd className="t-amount mt-1 break-words text-h2 font-semibold text-text">
        {value ?? <span className="text-text-muted">{connected ? 'Unavailable' : '—'}</span>}
      </dd>
    </div>
  );
}
