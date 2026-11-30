'use client';

import { useState } from 'react';
import { usePublicClient, useWalletClient } from 'wagmi';
import { FeeBreakdown } from '@/components/app/fee-breakdown';
import { useNetworkFee } from '@/components/app/use-network-fee';
import { Alert, Button } from '@/components/ui/primitives';
import { TxLink } from '@/components/app/tx-link';
import { ConnectionSkeleton } from '@/components/wallet/connection-skeleton';
import { WrongNetworkNotice } from '@/components/wallet/wrong-network';
import { WalletBalances } from '@/components/wallet/wallet-balances';
import { WalletConnectButton } from '@/components/wallet/wallet-connect-button';
import { LinkThisWalletButton } from '@/components/wallet/wallet-link';
import { api } from '@/lib/api-client';
import { refreshWalletBalances } from '@/lib/wallet/balances/use-wallet-balances';
import type { PaymentDetailView, PaymentView, TxParamsView } from '@/lib/api';
import { shortAddress } from '@/lib/format';
import { useWalletConnection } from '@/lib/wallet/use-wallet-connection';
import { createPayoutChain } from '@/lib/wallet/payout-chain';
import { runPayout } from '@/lib/wallet/payout-flow';
import type { PayoutStep } from '@/lib/wallet/payout-flow';
import { friendlyTxError } from '@/lib/wallet/tx-errors';
import type { FriendlyError } from '@/lib/wallet/tx-errors';

const STEP_TEXT: Record<PayoutStep, string> = {
  checking: 'Checking your wallet balance…',
  approving: 'Approve the amount in your wallet…',
  waiting_for_approval: 'Waiting for the approval to be confirmed on QIE…',
  confirming: 'Preparing your payment…',
  sending: 'Confirm the payment in your wallet…',
  reporting: 'Recording your payment…',
};

/**
 * Step 4: sign with the connected wallet. The wallet must be one of the organization's linked wallets (the money is
 * matched to its sender later). Everything the transaction is built from comes from the SERVER's payment record
 * (`tx`), never from the form. Nothing here ever marks a payment complete: it ends at "Confirming on QIE".
 */
export function SignStep({
  payment,
  tx,
  linkedWallets,
  onSent,
  onCancel,
  cancelling,
}: {
  payment: PaymentView;
  tx: TxParamsView;
  /** Addresses of the organization's verified wallets. */
  linkedWallets: string[];
  onSent: (payment: PaymentDetailView) => void;
  onCancel: () => void;
  cancelling: boolean;
}) {
  const net = useWalletConnection(); // the one wallet connection every screen reads
  const { address, disconnect } = net;
  const publicClient = usePublicClient();
  const { data: walletClient } = useWalletClient();
  const [running, setRunning] = useState<PayoutStep | null>(null);
  const [failure, setFailure] = useState<FriendlyError | null>(null);
  const networkFee = useNetworkFee('payout');

  const ready = net.onChain && net.chainId === tx.chainId;
  const linked =
    address !== undefined && linkedWallets.some((w) => w.toLowerCase() === address.toLowerCase());
  const amount = BigInt(tx.amountUnits);
  const fee = BigInt(tx.feeUnits);

  async function send() {
    if (!publicClient || !walletClient || !address) return;
    setFailure(null);
    setRunning('checking');
    let latest: PaymentDetailView | null = null;
    try {
      await runPayout({
        chain: createPayoutChain(publicClient, walletClient),
        tx: {
          ref: tx.ref,
          router: tx.router,
          token: tx.token,
          recipient: tx.recipient,
          amountUnits: amount,
          senderPaysUnits: BigInt(tx.senderPaysUnits),
        },
        account: address,
        report: async (txHash) => {
          latest = await api.post<PaymentDetailView>(`/api/v1/payments/${payment.id}/submitted`, {
            txHash,
          });
        },
        onStep: setRunning,
      });
      refreshWalletBalances(); // the money has left the wallet: every balance on screen is read again
      if (latest) onSent(latest);
    } catch (e) {
      setFailure(friendlyTxError(e));
      setRunning(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-h2 font-semibold text-text">Sign and send</h2>
        <p className="mt-1 text-body text-text-muted">
          Sending to <strong className="text-text">{payment.recipient?.name}</strong>
          {' · '}
          <span className="font-mono text-caption">{shortAddress(tx.recipient)}</span>
        </p>
      </div>

      <FeeBreakdown
        kind="payout"
        amountUnits={amount}
        feeUnits={fee}
        feeBps={payment.feeBps}
        netUnits={BigInt(tx.senderPaysUnits)}
        networkFeeDisplay={networkFee?.display}
        networkFeeSource={networkFee?.source}
      />

      {/* The same QIE and QUSDC balances every screen shows (one shared hook). */}
      <WalletBalances variant="list" />

      {net.settling ? (
        <ConnectionSkeleton />
      ) : !ready && net.wrongNetwork ? (
        <WrongNetworkNotice net={net} />
      ) : !ready ? (
        <div className="space-y-2">
          <p className="text-body text-text-muted">
            Connect the wallet you pay from. We switch it to the QIE network if needed.
          </p>
          <WalletConnectButton
            allowCreate
            action={{ label: (name) => `Connect ${name}`, run: async () => undefined }}
          />
        </div>
      ) : !linked ? (
        <div className="space-y-3">
          <Alert tone="warning">
            This wallet ({shortAddress(address ?? '')}) is not linked to your account. Payments must
            be sent from a linked wallet. Link this one with a free signature, or switch to a linked
            wallet.
          </Alert>
          <LinkThisWalletButton />
          <Button full={false} variant="secondary" onClick={() => disconnect()}>
            Disconnect this wallet
          </Button>
        </div>
      ) : (
        <p className="text-caption text-text-muted">
          Paying from {shortAddress(address ?? '')}.{' '}
          <button
            type="button"
            className="inline-flex min-h-11 items-center underline underline-offset-2"
            onClick={() => disconnect()}
          >
            Use a different wallet
          </button>
        </p>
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

      <div className="flex flex-wrap justify-between gap-3">
        <Button
          full={false}
          variant="secondary"
          disabled={running !== null}
          busy={cancelling}
          onClick={onCancel}
        >
          Cancel payment
        </Button>
        <Button
          full={false}
          size="lg"
          busy={running !== null}
          disabled={!ready || !linked || !walletClient || failure?.txHash !== undefined}
          onClick={() => void send()}
        >
          {failure?.kind === 'rejected' ? 'Try again' : 'Approve and send'}
        </Button>
      </div>
    </div>
  );
}
