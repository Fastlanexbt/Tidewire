'use client';

import { OWN_WALLET_MESSAGE, payerIsMerchant } from '@tidewire/core/checkout';
import { formatAmount } from '@tidewire/core/money';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useAccount, useDisconnect, usePublicClient, useWalletClient } from 'wagmi';
import { AddressDisplay } from '@/components/app/address-display';
import { ConfirmationPanel } from '@/components/app/confirmation-panel';
import { FeeBreakdown } from '@/components/app/fee-breakdown';
import { TxLink } from '@/components/app/tx-link';
import { buttonClass } from '@/components/ui/button-styles';
import { Card } from '@/components/ui/card';
import { Alert, Button } from '@/components/ui/primitives';
import { PayWithQie, SwapDone } from './pay-with-qie';
import { usePayerBalances } from './use-balances';
import { WalletConnectButton } from '@/components/wallet/wallet-connect-button';
import { api, ApiError, errorMessage } from '@/lib/api-client';
import type { IntentView, PublicPaymentView } from '@/lib/api';
import { buildCheckoutChecks } from '@/lib/checkout/checks';
import { failureText, shortAddress } from '@/lib/format';
import { tokenNote } from '@/lib/token-info';
import { appChainParams } from '@/lib/wallet/app-chain';
import { createPayoutChain } from '@/lib/wallet/payout-chain';
import { runPayout } from '@/lib/wallet/payout-flow';
import type { PayoutStep } from '@/lib/wallet/payout-flow';
import { friendlyTxError, PayoutFlowError } from '@/lib/wallet/tx-errors';
import type { FriendlyError } from '@/lib/wallet/tx-errors';

export type CheckoutTarget = { kind: 'invoice'; publicId: string } | { kind: 'link'; slug: string };

export interface CheckoutQuote {
  chainId: number;
  amountUnits: string;
  feeBps: number;
  token: { address: string; symbol: string };
  /** The merchant's receiving wallet (public). The same wallet cannot pay it; null when unknown (the signing step checks again). */
  merchantAddress?: string | null;
}

const POLL_MS = 3000;
const TERMINAL_BAD = new Set(['FAILED', 'EXPIRED', 'CANCELLED', 'UNDER_REVIEW']);

const STEP_TEXT: Record<PayoutStep, string> = {
  checking: 'Checking your wallet balance…',
  approving: 'Approve the exact amount in your wallet…',
  waiting_for_approval: 'Waiting for the approval to be confirmed on QIE…',
  confirming: 'Preparing your payment…',
  sending: 'Confirm the payment in your wallet…',
  reporting: 'Recording your payment…',
};

type Sent = { paymentId: string; ref: string; txHash: string };

const storeKey = (target: CheckoutTarget) =>
  `tidewire:checkout:${target.kind === 'invoice' ? target.publicId : target.slug}`;
const intentPath = (target: CheckoutTarget) =>
  target.kind === 'invoice'
    ? `/api/v1/public/checkout/invoice/${target.publicId}/intent`
    : `/api/v1/public/checkout/link/${target.slug}/intent`;

/** The payment the person already sent from this browser (so a reload keeps watching it instead of paying twice). */
function readStored(target: CheckoutTarget): string | null {
  try {
    return sessionStorage.getItem(storeKey(target));
  } catch {
    return null; // private mode: no resume-after-reload, nothing else is lost
  }
}

function parseSent(raw: string | null): Sent | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Sent;
  } catch {
    return null;
  }
}

/** sessionStorage never notifies this tab, and nothing else writes it while the page is open. */
const subscribeNever = () => () => undefined;

/**
 * The payer's side of ONE shared checkout (invoice or payment link): the amount, the fee, the token's address,
 * "connect a wallet", then one button that approves EXACTLY the amount, pays, and watches the status live.
 * Everything signed comes from the server's intent; the page only ever reaches "Confirming on QIE" by itself. Only the
 * indexer completes a payment, and this component just reads that and shows the receipt link.
 */
export function CheckoutPay({
  target,
  quote,
  organizationName,
  reusable = false,
}: {
  target: CheckoutTarget;
  quote: CheckoutQuote;
  organizationName: string;
  /** A reusable payment link: after a completed payment the same page can pay again. */
  reusable?: boolean;
}) {
  const { address, chainId, status } = useAccount();
  const { disconnect } = useDisconnect();
  const publicClient = usePublicClient();
  const { data: walletClient } = useWalletClient();
  const [running, setRunning] = useState<PayoutStep | null>(null);
  const [failure, setFailure] = useState<FriendlyError | null>(null);
  // A payment this browser already sent (a reload must keep watching it, never invite a second payment). The server
  // snapshot is null so the first render matches the server's; the stored value appears right after hydration.
  const storedRaw = useSyncExternalStore(
    subscribeNever,
    () => readStored(target),
    () => null,
  );
  const stored = useMemo(() => parseSent(storedRaw), [storedRaw]);
  const [justSent, setSent] = useState<Sent | null>(null);
  const [cleared, setCleared] = useState(false);
  const [swapHash, setSwapHash] = useState<string | null>(null);
  const sent = justSent ?? (cleared ? null : stored);
  const [live, setLive] = useState<PublicPaymentView | null>(null);

  const amount = BigInt(quote.amountUnits);
  const fee = (amount * BigInt(quote.feeBps)) / 10_000n;
  const note = tokenNote(quote.chainId, quote.token.address);
  const networkName = appChainParams().name;
  const ready = status === 'connected' && address !== undefined && chainId === quote.chainId;
  // The payer's own balances: when QUSDC is short, Pay is held back and Pay with QIE (below) is offered in its place.
  const { balances, refresh: refreshBalances } = usePayerBalances(
    ready ? address : undefined,
    quote.token.address,
  );
  // The merchant's own receiving wallet cannot pay itself: say so, and offer neither Pay nor a swap.
  const payingSelf = ready && payerIsMerchant(address, quote.merchantAddress);
  const shortfall =
    !payingSelf && balances && balances.qusdc < amount ? amount - balances.qusdc : 0n;

  // Live status every 3 s until the indexer completes the payment (or it ends badly).
  const done = live?.status === 'COMPLETED' || (live !== null && TERMINAL_BAD.has(live.status));
  useEffect(() => {
    if (!sent || done) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const next = await api.get<PublicPaymentView>(
          `/api/v1/public/payments/${sent.paymentId}?ref=${encodeURIComponent(sent.ref)}`,
        );
        if (!cancelled) setLive(next);
      } catch {
        // A missed poll is harmless; the next one tries again.
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [sent, done]);

  async function pay() {
    if (!publicClient || !walletClient || !address) return;
    setFailure(null);
    setRunning('checking');
    const box: { record: Sent | null } = { record: null };
    try {
      if (payerIsMerchant(address, quote.merchantAddress)) {
        setFailure({ kind: 'unknown', message: OWN_WALLET_MESSAGE });
        setRunning(null);
        return;
      }
      const intent = await api.post<IntentView>(intentPath(target), {}, { idempotent: true });
      // The server's own merchant address is the authority: stop before anything is approved or signed.
      if (payerIsMerchant(address, intent.merchant)) {
        setFailure({ kind: 'unknown', message: OWN_WALLET_MESSAGE });
        setRunning(null);
        return;
      }
      if (intent.chainId !== quote.chainId || BigInt(intent.amount.units) !== amount) {
        setFailure({
          kind: 'unknown',
          message: 'The amount changed. Reload this page and check it before paying.',
        });
        setRunning(null);
        return;
      }
      await runPayout({
        chain: createPayoutChain(publicClient, walletClient),
        tx: {
          method: 'pay',
          ref: intent.ref,
          router: intent.router,
          token: intent.token,
          recipient: intent.merchant,
          amountUnits: BigInt(intent.amount.units),
          senderPaysUnits: BigInt(intent.amount.units), // the fee comes out of the merchant's side
        },
        account: address,
        report: async (txHash) => {
          const record: Sent = { paymentId: intent.paymentId, ref: intent.ref, txHash };
          box.record = record;
          try {
            sessionStorage.setItem(storeKey(target), JSON.stringify(record));
          } catch {
            // Private mode: the status still shows; only the resume-after-reload convenience is lost.
          }
          await api.post(`/api/v1/public/payments/${intent.paymentId}/submitted`, {
            ref: intent.ref,
            txHash,
          });
        },
        onStep: setRunning,
      });
      setSent(box.record);
      setRunning(null);
    } catch (e) {
      // Sent, but the server could not be told: the indexer still completes it, so keep watching it.
      if (box.record && e instanceof PayoutFlowError && e.kind === 'report_failed')
        setSent(box.record);
      setFailure(
        e instanceof ApiError ? { kind: 'unknown', message: errorMessage(e) } : friendlyTxError(e),
      );
      setRunning(null);
    }
  }

  // ── after the transaction was sent ──
  if (sent) {
    const completed = live?.status === 'COMPLETED';
    const bad = live && TERMINAL_BAD.has(live.status) ? live : null;
    return (
      <Card as="section" className="space-y-4">
        <div aria-live="polite" className="space-y-3">
          {completed ? (
            <div
              data-testid="payment-success"
              className="flex flex-col items-center gap-3 py-4 text-center"
            >
              <span
                aria-hidden="true"
                className="flex size-14 items-center justify-center rounded-full bg-success-600 text-text-inverse"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="size-7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              </span>
              <p className="text-[26px] font-semibold leading-8 tracking-[-0.03em] text-text">
                Payment received.
              </p>
              <p className="text-body-lg text-text-muted">
                {organizationName} has been paid {formatAmount(amount)} USD.
              </p>
            </div>
          ) : bad ? (
            <Alert tone={bad.status === 'UNDER_REVIEW' ? 'warning' : 'danger'}>
              {failureText(bad.failureCode, null) ?? 'This payment did not complete.'}
            </Alert>
          ) : (
            <Alert tone="info">
              Payment sent. Confirming on QIE. This usually takes a few seconds, and you can keep
              this page open.
            </Alert>
          )}
        </div>
        <p className="text-body">
          <TxLink hash={sent.txHash} />
        </p>
        {completed && reusable ? (
          <Button
            full
            variant="secondary"
            onClick={() => {
              try {
                sessionStorage.removeItem(storeKey(target));
              } catch {
                // nothing stored, nothing to clear
              }
              setSent(null);
              setLive(null);
              setCleared(true);
            }}
          >
            Make another payment
          </Button>
        ) : null}
        {completed && live?.receiptUrl ? (
          <a href={live.receiptUrl} className={buttonClass({ size: 'lg', full: true })}>
            View your receipt
          </a>
        ) : null}
      </Card>
    );
  }

  return (
    <Card as="section" className="space-y-5">
      <FeeBreakdown
        kind="checkout"
        amountUnits={amount}
        feeUnits={fee}
        feeBps={quote.feeBps}
        netUnits={amount}
      />
      <p className="text-caption text-text-muted">
        You also pay a small network fee in QIE from your wallet. It goes to the QIE network, not to
        Tidewire.
      </p>

      <ConfirmationPanel
        title="Check before you sign"
        rows={[
          {
            label: 'Pay to',
            value: quote.merchantAddress ? (
              <AddressDisplay value={quote.merchantAddress} label="Merchant wallet" />
            ) : (
              organizationName
            ),
          },
          {
            label: 'Token',
            value: (
              <span className="inline-flex flex-wrap items-center justify-end gap-x-2">
                {quote.token.symbol}
                <AddressDisplay value={quote.token.address} label="Token address" full />
              </span>
            ),
          },
          { label: 'You pay', value: `${formatAmount(amount)} USD`, strong: true },
          { label: 'Network', value: networkName },
        ]}
        checks={buildCheckoutChecks({
          note,
          tokenSymbol: quote.token.symbol,
          merchantAddress: quote.merchantAddress,
          amountUnits: amount,
          walletReady: ready,
          walletConnected: status === 'connected' && address !== undefined,
          networkName,
          payingSelf,
        })}
      />
      <p className="text-caption text-text-muted">{note.text}</p>

      {note.kind === 'unverified' ? (
        <Alert>{note.text}</Alert>
      ) : (
        <>
          {!ready ? (
            <div className="space-y-2">
              <p className="text-body text-text-muted">
                Connect the wallet you pay from. We switch it to the QIE network if needed.
              </p>
              <WalletConnectButton
                action={{ label: (name) => `Connect ${name}`, run: async () => undefined }}
              />
            </div>
          ) : (
            <div className="space-y-3">
              {payingSelf ? (
                <div data-testid="own-wallet-block">
                  <Alert tone="warning">{OWN_WALLET_MESSAGE}</Alert>
                </div>
              ) : null}
              <Button
                size="lg"
                busy={running !== null}
                disabled={
                  !walletClient || failure?.txHash !== undefined || shortfall > 0n || payingSelf
                }
                onClick={() => void pay()}
              >
                {failure?.kind === 'rejected' ? 'Try again' : `Pay ${formatAmount(amount)} USD`}
              </Button>
              <p className="text-center text-caption text-text-muted">
                Paying from {shortAddress(address)}.{' '}
                <button
                  type="button"
                  className="underline underline-offset-2"
                  onClick={() => disconnect()}
                >
                  Use a different wallet
                </button>
              </p>
            </div>
          )}
        </>
      )}

      <div aria-live="polite" className="space-y-3">
        {running ? <Alert tone="info">{STEP_TEXT[running]}</Alert> : null}
        {failure ? (
          <Alert tone={failure.kind === 'rejected' ? 'info' : 'danger'}>
            <p>{failure.message}</p>
            {failure.kind === 'insufficient_native' ? (
              <p className="mt-2">
                <a
                  href="https://dex.qie.digital"
                  target="_blank"
                  rel="noreferrer noopener"
                  className="font-medium underline underline-offset-4"
                >
                  Get QIE on QIEDEX
                </a>
              </p>
            ) : null}
            {failure.txHash ? (
              <p className="mt-2">
                <TxLink hash={failure.txHash} />
              </p>
            ) : null}
          </Alert>
        ) : null}
      </div>

      {/* The "Pay with QIE" slot (M8b): empty unless the payer is short of QUSDC and QIEDEX exists on this network. */}
      <div data-slot="pay-with-qie">
        {ready && address && balances && shortfall > 0n ? (
          <PayWithQie
            account={address}
            shortfallUnits={shortfall}
            qieBalanceWei={balances.qie}
            tokenSymbol={quote.token.symbol}
            onSwapped={(hash) => {
              setSwapHash(hash);
              refreshBalances();
            }}
          />
        ) : swapHash && !justSent ? (
          <SwapDone hash={swapHash} tokenSymbol={quote.token.symbol} />
        ) : null}
      </div>
    </Card>
  );
}
