'use client';

import { useState } from 'react';
import { useAccount, useDisconnect, usePublicClient, useWalletClient } from 'wagmi';
import { FeeBreakdown } from '@/components/app/fee-breakdown';
import { useNetworkFee } from '@/components/app/use-network-fee';
import { Alert, Button } from '@/components/ui/primitives';
import { TxLink } from '@/components/app/tx-link';
import { WalletConnectButton } from '@/components/wallet/wallet-connect-button';
import { api } from '@/lib/api-client';
import type { PaymentDetailView, PaymentView, TxParamsView } from '@/lib/api';
import { shortAddress } from '@/lib/format';
import { useWalletNetwork } from '@/lib/wallet/use-wallet-network';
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
  const { address, chainId, status } = useAccount();
  const { disconnect } = useDisconnect();
  const publicClient = usePublicClient();
  const { data: walletClient } = useWalletClient();
  const [running, setRunning] = useState<PayoutStep | null>(null);
  const [failure, setFailure] = useState<FriendlyError | null>(null);
  const networkFee = useNetworkFee('payout');
  const net = useWalletNetwork();

  const ready = status === 'connected' && address !== undefined && chainId === tx.chainId;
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

      {!ready && net.wrongNetwork ? (
        <div className="space-y-3">
          <Alert tone="warning">
            Your wallet is on a different network. Payments are made on {net.networkName}. Switch
            networks to continue; nothing has been sent.
          </Alert>
          {net.error ? <Alert>{net.error}</Alert> : null}
          <Button full={false} busy={net.switching} onClick={() => void net.switchNetwork()}>
            Switch to {net.networkName}
          </Button>
        </div>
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
            This wallet ({shortAddress(address)}) is not linked to your organization. Payments must
            be sent from a linked wallet. Switch to a linked wallet, or link this one from your
            overview.
          </Alert>
          <Button full={false} variant="secondary" onClick={() => disconnect()}>
            Disconnect this wallet
          </Button>
        </div>
      ) : (
        <p className="text-caption text-text-muted">
          Paying from {shortAddress(address)}.{' '}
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
