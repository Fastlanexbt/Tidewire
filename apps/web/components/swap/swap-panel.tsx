'use client';

import { formatAmount } from '@tidewire/core/money';
import {
  DEFAULT_SWAP_SLIPPAGE_BPS,
  SLIPPAGE_CHOICES_BPS,
  SWAP_GAS_RESERVE_WEI,
  SWAP_PAIRS,
} from '@tidewire/core/swap';
import { useEffect, useState } from 'react';
import type { Hex } from 'viem';
import { usePublicClient, useWalletClient } from 'wagmi';
import { ConfirmStatus } from '@/components/app/confirm-status';
import { TxLink } from '@/components/app/tx-link';
import { MoneyInput } from '@/components/ui/money-input';
import { Alert, Button } from '@/components/ui/primitives';
import { ConnectionSkeleton } from '@/components/wallet/connection-skeleton';
import { WalletBalances } from '@/components/wallet/wallet-balances';
import { WalletConnectButton } from '@/components/wallet/wallet-connect-button';
import { WrongNetworkNotice } from '@/components/wallet/wrong-network';
import { useWalletConnection } from '@/lib/wallet/use-wallet-connection';
import {
  refreshWalletBalances,
  useWalletBalances,
} from '@/lib/wallet/balances/use-wallet-balances';
import { api, errorMessage } from '@/lib/api-client';
import { describeConfirmation } from '@/lib/confirm/describe';
import { useChainConfirmations } from '@/lib/confirm/use-chain-confirmations';
import { friendlyTxError } from '@/lib/wallet/tx-errors';
import type { FriendlyError } from '@/lib/wallet/tx-errors';
import { SwapBlocked, SwapSummary, show } from './swap-summary';
import type { AvailablePlan, PlanAnswer } from './swap-summary';

const QUOTE_DELAY_MS = 700;
const QIE_DECIMALS = 18;
const [PAIR_A, PAIR_B] = SWAP_PAIRS[0] ?? ['QIE', 'QUSDC'];

/**
 * The swap page for BOTH account types (the Individual's /swap and the Business /app/swap): QIE to the token and the token to QIE
 * (a flip button), exact input, through QIEDEX. The quote, the minimum received and the fee are shown before anything is signed;
 * the server has already re-checked the transaction; swapping from QIE never spends the network-fee reserve, and swapping from
 * the token needs a little QIE for fees. One approval (for exactly the amount) then one swap when the token is the one given.
 */
export function SwapPanel({
  tokenSymbol,
  tokenDecimals,
}: {
  tokenAddress: string;
  tokenSymbol: string;
  tokenDecimals: number;
}) {
  const net = useWalletConnection(); // the one wallet connection every screen reads
  const { address } = net;
  const publicClient = usePublicClient();
  const { data: walletClient } = useWalletClient();
  // The same balances every screen shows (one shared hook; it follows the wallet the chip shows).
  const { snapshot } = useWalletBalances();
  const balances = snapshot ? { qusdc: snapshot.tokenUnits ?? 0n, qie: snapshot.qieWei } : null;

  const [fromId, setFromId] = useState<string>(PAIR_A);
  const toId = fromId === PAIR_A ? PAIR_B : PAIR_A;
  const [amountText, setAmountText] = useState('');
  const [typed, setTyped] = useState<bigint | null>(null);
  const [want, setWant] = useState<bigint | null>(null);
  const [slippageBps, setSlippageBps] = useState<number>(DEFAULT_SWAP_SLIPPAGE_BPS);
  const [round, setRound] = useState(0);
  const [answer, setAnswer] = useState<{ key: string; plan?: PlanAnswer; error?: string } | null>(
    null,
  );
  const [busy, setBusy] = useState<'approving' | 'sending' | 'confirming' | null>(null);
  const [failure, setFailure] = useState<FriendlyError | null>(null);
  // A swap that was sent: the screen watches it on the chain (0/3 to 3/3). Everything below is DERIVED from what the chain says.
  const [pendingHash, setPendingHash] = useState<string | null>(null);
  const watched = useChainConfirmations(pendingHash);
  const watching = pendingHash !== null && watched.outcome === 'pending';
  const doneHash = pendingHash !== null && watched.outcome === 'success' ? pendingHash : null;
  const swapReverted = pendingHash !== null && watched.outcome === 'reverted';
  const watchView = describeConfirmation({
    status: 'SETTLING',
    progress: watched.progress,
    elapsedMs: watched.elapsedMs,
  });
  // The swap settled or reverted: every balance on screen is read from the chain again.
  useEffect(() => {
    if (doneHash !== null || swapReverted) refreshWalletBalances();
  }, [doneHash, swapReverted]);
  const shownFailure: FriendlyError | null =
    failure ??
    (swapReverted
      ? {
          kind: 'contract',
          message:
            'The swap did not go through. Nothing was spent except the network fee. Try again.',
        }
      : null);

  const symbolOf = (id: string) => (id === 'QIE' ? 'QIE' : tokenSymbol);
  const decimalsOf = (id: string) => (id === 'QIE' ? QIE_DECIMALS : tokenDecimals);
  const fromNative = fromId === 'QIE';
  const connected = net.connected;

  // What the wallet holds of the asset given, and what can be spent: from QIE the network-fee reserve stays behind.
  const held = balances ? (fromNative ? balances.qie : balances.qusdc) : null;
  const spendable =
    held === null
      ? null
      : fromNative
        ? held > SWAP_GAS_RESERVE_WEI
          ? held - SWAP_GAS_RESERVE_WEI
          : 0n
        : held;
  const needsFeeQie = !fromNative && balances !== null && balances.qie < SWAP_GAS_RESERVE_WEI;
  const overBalance = typed !== null && spendable !== null && typed > spendable;

  // The quote is asked for a moment after typing stops (it is a request to QIEDEX).
  useEffect(() => {
    const timer = setTimeout(() => setWant(typed), typed === null ? 0 : QUOTE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const key = `${address}:${fromId}:${want}:${slippageBps}:${round}`;
  useEffect(() => {
    if (!connected || want === null || want === 0n || overBalance) return;
    let cancelled = false;
    api
      .get<PlanAnswer>(
        `/api/v1/swap/plan?from=${fromId}&to=${toId}&amountIn=${want}&wallet=${address}&slippageBps=${slippageBps}`,
      )
      .then((plan) => !cancelled && setAnswer({ key, plan }))
      .catch((e) => !cancelled && setAnswer({ key, error: errorMessage(e) }));
    return () => {
      cancelled = true;
    };
  }, [connected, address, fromId, toId, want, slippageBps, key, overBalance]);
  const current = answer?.key === key && !overBalance ? answer : null;
  const plan = current?.plan?.available ? current.plan : null;

  function reset(clearAmount: boolean) {
    setFailure(null);
    setPendingHash(null);
    setAnswer(null);
    if (clearAmount) {
      setAmountText('');
      setTyped(null);
      setWant(null);
    }
    setRound((r) => r + 1);
  }

  function flip() {
    setFromId(toId);
    reset(true);
  }

  async function run(p: AvailablePlan) {
    if (!walletClient || !publicClient || !address) return;
    setFailure(null);
    setPendingHash(null);
    if (Math.floor(Date.now() / 1000) >= p.deadline - 30) {
      setRound((r) => r + 1); // an offer past its deadline is refreshed, not sent
      return;
    }
    const send = async (tx: { to: string; data: string; valueWei: string }, wait: boolean) => {
      const request = {
        account: address as Hex,
        to: tx.to as Hex,
        data: tx.data as Hex,
        value: BigInt(tx.valueWei),
      };
      await publicClient.call(request); // a swap that would be refused shows as words before the wallet asks for a signature
      const hash = await walletClient.sendTransaction({ ...request, chain: walletClient.chain });
      if (!wait) return { hash, ok: true };
      const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
      return { hash, ok: receipt.status === 'success' };
    };
    try {
      if (p.approval) {
        setBusy('approving');
        const approved = await send(p.approval.tx, true);
        if (!approved.ok) {
          setFailure({
            kind: 'contract',
            message: 'The approval did not go through. Nothing was swapped. Try again.',
          });
          setBusy(null);
          return;
        }
        // The swap quote carries its own deadline: ask again so it is fresh (the allowance is now in place).
        setBusy(null);
        setRound((r) => r + 1);
        return;
      }
      setBusy('sending');
      // Sent: from here the screen watches the transaction (0/3 to 3/3) and says "Swapped" only once it is confirmed.
      const swapped = await send(p.tx, false);
      setBusy(null);
      setPendingHash(swapped.hash);
      refreshWalletBalances();
    } catch (e) {
      setFailure(friendlyTxError(e));
      setBusy(null);
    }
  }

  const fromSymbol = symbolOf(fromId);
  const toSymbol = symbolOf(toId);
  return (
    <div className="space-y-6">
      <WalletBalances variant="list" />

      <div className="space-y-2">
        <MoneyInput
          label={`You pay (${fromSymbol})`}
          value={amountText}
          decimals={decimalsOf(fromId)}
          unit={fromSymbol}
          disabled={doneHash !== null || watching}
          error={
            overBalance
              ? `More than you can swap: ${spendable === null ? '' : show(spendable, decimalsOf(fromId))} ${fromSymbol}`
              : null
          }
          onChange={(text, units) => {
            setAmountText(text);
            setTyped(units);
            setFailure(null);
          }}
          hint={
            fromNative
              ? `The most you can swap keeps ${show(SWAP_GAS_RESERVE_WEI, QIE_DECIMALS)} QIE for network fees.`
              : undefined
          }
        />
        {held !== null ? (
          <p className="text-caption text-text-muted">
            Your {fromSymbol} balance:{' '}
            <span className="t-amount font-medium text-text">
              {show(held, decimalsOf(fromId))} {fromSymbol}
            </span>
          </p>
        ) : null}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={spendable === null || doneHash !== null || watching}
            onClick={() => {
              if (spendable === null) return;
              const text = formatAmount(spendable, decimalsOf(fromId), { minFraction: 0 }).replace(
                /,/g,
                '',
              );
              setAmountText(text);
              setTyped(spendable === 0n ? null : spendable);
            }}
            className="inline-flex min-h-11 items-center px-1 text-body font-medium text-brand-600 underline underline-offset-4 disabled:text-text-subtle"
          >
            Max
          </button>
          <button
            type="button"
            onClick={flip}
            disabled={busy !== null || watching}
            aria-label={`Swap direction: now ${fromSymbol} to ${toSymbol}. Switch to ${toSymbol} to ${fromSymbol}`}
            className="inline-flex size-11 items-center justify-center rounded-full border border-border-strong bg-surface text-text hover:bg-surface-2 disabled:opacity-60"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3" />
            </svg>
          </button>
          <p className="text-body text-text-muted">
            You get <span className="font-medium text-text">{toSymbol}</span>
          </p>
        </div>
      </div>

      <fieldset className="space-y-1">
        <legend className="text-caption text-text-muted">
          Slippage: the price move you accept
        </legend>
        <div className="flex gap-2">
          {SLIPPAGE_CHOICES_BPS.map((bps) => (
            <button
              key={bps}
              type="button"
              aria-pressed={slippageBps === bps}
              onClick={() => setSlippageBps(bps)}
              className={`min-h-11 flex-1 rounded-full border px-3 text-body font-medium ${slippageBps === bps ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-border-strong bg-surface text-text hover:bg-surface-2'}`}
            >
              {formatAmount(BigInt(bps), 2, { minFraction: 1 })}%
            </button>
          ))}
        </div>
      </fieldset>

      {net.settling ? (
        <ConnectionSkeleton />
      ) : net.wrongNetwork ? (
        <WrongNetworkNotice net={net} what="Swaps" />
      ) : !connected ? (
        <div className="space-y-2">
          <p className="text-body text-text-muted">Connect your wallet to get a price and swap.</p>
          <WalletConnectButton
            allowCreate
            action={{ label: (name) => `Connect ${name}`, run: async () => undefined }}
          />
        </div>
      ) : watching && pendingHash ? (
        <ConfirmStatus view={watchView} txHash={pendingHash} />
      ) : doneHash ? (
        <>
          <Alert tone="success">
            <p>
              <strong>Swapped.</strong> The {toSymbol} is in your wallet and your balances are
              updated.
            </p>
            <p className="mt-1">
              <TxLink hash={doneHash} />
            </p>
          </Alert>
          <Button full variant="secondary" onClick={() => reset(true)}>
            Swap again
          </Button>
        </>
      ) : (
        <div className="space-y-4">
          {needsFeeQie ? (
            <Alert tone="warning">
              You need a little QIE (at least {show(SWAP_GAS_RESERVE_WEI, QIE_DECIMALS)}) in this
              wallet to pay the network fee of a swap from {tokenSymbol}.
            </Alert>
          ) : null}
          {current?.error ? <Alert tone="info">{current.error}</Alert> : null}
          {current?.plan && !current.plan.available ? <SwapBlocked plan={current.plan} /> : null}
          {want !== null && want > 0n && !overBalance && !current ? (
            <p className="text-caption text-text-muted">Looking for the best price…</p>
          ) : null}
          {plan ? (
            <>
              <SwapSummary plan={plan} />
              {fromNative && balances && balances.qie < BigInt(plan.qieNeededWei) ? (
                <Alert tone="warning">
                  You do not have enough QIE: this swap and the network fee need about{' '}
                  {show(BigInt(plan.qieNeededWei), QIE_DECIMALS)} QIE and the wallet holds{' '}
                  {show(balances.qie, QIE_DECIMALS)}.
                </Alert>
              ) : (
                <Button
                  busy={busy !== null}
                  disabled={walletClient === undefined || needsFeeQie}
                  onClick={() => void run(plan)}
                  data-testid="swap-confirm"
                >
                  {plan.approval ? `Approve ${fromSymbol}` : `Swap ${fromSymbol} for ${toSymbol}`}
                </Button>
              )}
            </>
          ) : null}
          {busy ? (
            <Alert tone="info">
              {busy === 'approving'
                ? 'Confirm the approval in your wallet…'
                : busy === 'sending'
                  ? 'Confirm the swap in your wallet…'
                  : 'Waiting for the swap to be confirmed on QIE…'}
            </Alert>
          ) : null}
          {shownFailure ? (
            <Alert tone={shownFailure.kind === 'rejected' ? 'info' : 'danger'}>
              {shownFailure.message}
            </Alert>
          ) : null}
        </div>
      )}

      <p className="text-caption text-text-muted">
        QIE liquidity is limited, so one swap is limited to about $130 to $140 at most, and a swap
        above 3% price impact is refused. Keep a little QIE for network fees.
      </p>
    </div>
  );
}
