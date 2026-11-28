'use client';

import { formatAmount } from '@tidewire/core/money';
import { useEffect, useState } from 'react';
import type { Hex } from 'viem';
import { usePublicClient, useWalletClient } from 'wagmi';
import { TxLink } from '@/components/app/tx-link';
import { Alert, Button } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api-client';
import { friendlyTxError } from '@/lib/wallet/tx-errors';
import type { FriendlyError } from '@/lib/wallet/tx-errors';

/** What `GET /api/v1/public/swap/pay-with-qie` answers (the server's re-checked plan, or why there is none). */
type Plan =
  | {
      available: true;
      tx: { to: string; data: string; valueWei: string; chainId: number };
      amountOutUnits: string;
      amountInWei: string;
      maxAmountInWei: string;
      /** The QIE the wallet must hold: the maximum plus a reserve for network fees. */
      qieNeededWei: string;
      priceImpactBps: number;
      totalCostPct: number;
      deadline: number;
    }
  | { available: false; reason: string; message: string };

/** QIE in wei to 4 decimals, rounded up so a cost is never understated: "31.6796". */
const qie = (wei: bigint): string => {
  const unit = 10n ** 14n;
  return formatAmount((wei + unit - 1n) / unit, 4, { minFraction: 2 });
};
const percent = (bps: number): string => `${formatAmount(BigInt(bps), 2, { minFraction: 2 })}%`;

/**
 * "Pay with QIE" (the marked slot on the checkout). When the payer holds too little QUSDC, it offers to buy EXACTLY the
 * missing QUSDC with QIE from QIEDEX (step 1: one swap transaction, native QIE in, so no approval), after which the normal
 * "Pay" button (step 2, the usual exact approve and pay()) is enabled. The merchant always receives the invoice amount in
 * QUSDC. Shown only when there is a shortfall; absent entirely where there is no QIEDEX (nothing is promised). The quote,
 * price impact and the most QIE that can be spent are shown before anything is signed; a swap above 3% price impact is not
 * offered, and the server has already re-checked the transaction against what was asked (token, router, wallet, amount).
 */
export function PayWithQie({
  account,
  shortfallUnits,
  qieBalanceWei,
  tokenSymbol,
  onSwapped,
}: {
  account: string;
  /** How much QUSDC the payer is short of (always > 0 here). */
  shortfallUnits: bigint;
  qieBalanceWei: bigint;
  tokenSymbol: string;
  /**
   * Called when the swap is confirmed: the page re-reads the balances (which ends the shortfall, so this offer goes away)
   * and keeps showing {@link SwapDone} in its place.
   */
  onSwapped: (hash: string) => void;
}) {
  const publicClient = usePublicClient();
  const { data: walletClient } = useWalletClient();
  const [result, setResult] = useState<{ key: string; plan?: Plan; error?: string } | null>(null);
  const [busy, setBusy] = useState<'sending' | 'confirming' | null>(null);
  const [failure, setFailure] = useState<FriendlyError | null>(null);
  const [swapHash, setSwapHash] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  // One offer per (wallet, shortfall, refresh): a result for another key is simply not shown.
  const key = `${account}:${shortfallUnits}:${round}`;
  useEffect(() => {
    let cancelled = false;
    api
      .get<Plan>(`/api/v1/public/swap/pay-with-qie?amountOut=${shortfallUnits}&from=${account}`)
      .then((plan) => {
        if (!cancelled) setResult({ key, plan });
      })
      .catch((e) => {
        if (!cancelled) setResult({ key, error: errorMessage(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [account, shortfallUnits, key]);
  const current = result?.key === key ? result : null;
  const plan = current?.plan ?? null;
  const loadError = current?.error ?? null;
  if (swapHash) return <SwapDone hash={swapHash} tokenSymbol={tokenSymbol} />;
  if (loadError) return <Alert tone="info">{loadError}</Alert>;
  if (!plan)
    return <p className="text-caption text-text-muted">Looking for the best price in QIE…</p>;
  // No QIEDEX on this network: say nothing and promise nothing.
  if (!plan.available && plan.reason === 'not_configured') return null;
  if (!plan.available) return <Alert tone="info">{plan.message}</Alert>;

  const maxIn = BigInt(plan.maxAmountInWei);
  const needed = BigInt(plan.qieNeededWei);
  const short = qieBalanceWei < needed;

  async function swap() {
    if (!plan?.available || !walletClient || !publicClient) return;
    setFailure(null);
    // An offer older than its deadline is refreshed instead of sent.
    if (Math.floor(Date.now() / 1000) >= plan.deadline - 30) {
      setRound((r) => r + 1);
      return;
    }
    try {
      setBusy('sending');
      const request = {
        account: account as Hex,
        to: plan.tx.to as Hex,
        data: plan.tx.data as Hex,
        value: BigInt(plan.tx.valueWei),
      };
      // Simulate first, so a swap that would be refused shows as words before the wallet asks for a signature.
      await publicClient.call(request);
      const hash = await walletClient.sendTransaction({ ...request, chain: walletClient.chain });
      setBusy('confirming');
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== 'success') {
        setFailure({
          kind: 'contract',
          message:
            'The swap did not go through. Nothing was spent except the network fee. Try again.',
        });
        setBusy(null);
        return;
      }
      setSwapHash(hash);
      setBusy(null);
      onSwapped(hash);
    } catch (e) {
      setFailure(friendlyTxError(e));
      setBusy(null);
    }
  }

  return (
    <div
      className="space-y-3 rounded-card border border-border bg-surface-2 p-4"
      aria-live="polite"
    >
      <div>
        <p className="text-body font-medium text-text">Pay with QIE</p>
        <p className="text-caption text-text-muted">
          You are short of {formatAmount(shortfallUnits)} {tokenSymbol}. Swap some QIE for exactly
          that much on QIEDEX, then pay.
        </p>
      </div>
      <dl className="space-y-1 text-caption">
        <Row
          label="You receive"
          value={`exactly ${formatAmount(BigInt(plan.amountOutUnits))} ${tokenSymbol}`}
        />
        <Row label="You spend" value={`about ${qie(BigInt(plan.amountInWei))} QIE`} />
        <Row label="At most" value={`${qie(maxIn)} QIE (anything unspent comes back)`} />
        <Row
          label="Minimum received"
          value={`${formatAmount(BigInt(plan.amountOutUnits))} ${tokenSymbol} (the amount is exact)`}
        />
        <Row label="Price impact" value={percent(plan.priceImpactBps)} />
        <Row label="Pool fee and impact" value={`${plan.totalCostPct}%`} />
      </dl>
      {short ? (
        <Alert tone="warning">
          <p>
            You do not have enough QIE for this swap. This wallet holds {qie(qieBalanceWei)} QIE;
            the swap can use up to {qie(maxIn)} QIE and you also need a little for the network fees
            (about {qie(needed)} QIE in all).
          </p>
          <p className="mt-1">
            <a
              href="https://dex.qie.digital"
              target="_blank"
              rel="noreferrer noopener"
              className="font-medium underline underline-offset-4"
            >
              Get QIE or QUSDC on QIEDEX
            </a>
          </p>
        </Alert>
      ) : (
        <>
          <p className="text-caption text-text-muted">
            Keep a little QIE for the network fees of the swap and the payment.
          </p>
          <Button
            variant="secondary"
            busy={busy !== null}
            disabled={!walletClient}
            onClick={() => void swap()}
            data-testid="pay-with-qie-swap"
          >
            Swap QIE for {formatAmount(BigInt(plan.amountOutUnits))} {tokenSymbol}
          </Button>
        </>
      )}
      {busy ? (
        <Alert tone="info">
          {busy === 'sending'
            ? 'Confirm the swap in your wallet…'
            : 'Waiting for the swap to be confirmed on QIE…'}
        </Alert>
      ) : null}
      {failure ? (
        <Alert tone={failure.kind === 'rejected' ? 'info' : 'danger'}>{failure.message}</Alert>
      ) : null}
    </div>
  );
}

/** The confirmation that replaces the offer once the swap is done (the page keeps it after the shortfall is gone). */
export function SwapDone({ hash, tokenSymbol }: { hash: string; tokenSymbol: string }) {
  return (
    <Alert tone="success">
      <p>
        <strong>Swapped.</strong> You now have enough {tokenSymbol}. Press Pay to finish.
      </p>
      <p className="mt-1">
        <TxLink hash={hash} />
      </p>
    </Alert>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-text-muted">{label}</dt>
      <dd className="text-right text-text">{value}</dd>
    </div>
  );
}
