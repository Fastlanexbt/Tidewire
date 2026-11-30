'use client';

import { useState } from 'react';
import { usePublicClient, useWalletClient } from 'wagmi';
import { FeeBreakdown } from '@/components/app/fee-breakdown';
import { TxLink } from '@/components/app/tx-link';
import { useNetworkFee } from '@/components/app/use-network-fee';
import { Card, CardTitle } from '@/components/ui/card';
import { Alert, Button } from '@/components/ui/primitives';
import { ConnectionSkeleton } from '@/components/wallet/connection-skeleton';
import { WalletBalances } from '@/components/wallet/wallet-balances';
import { WrongNetworkNotice } from '@/components/wallet/wrong-network';
import { WalletConnectButton } from '@/components/wallet/wallet-connect-button';
import { LinkThisWalletButton } from '@/components/wallet/wallet-link';
import { api } from '@/lib/api-client';
import { refreshWalletBalances } from '@/lib/wallet/balances/use-wallet-balances';
import type { BatchDetailView, BatchTxView, BatchView } from '@/lib/api';
import { shortAddress } from '@/lib/format';
import { useWalletConnection } from '@/lib/wallet/use-wallet-connection';
import { createPayoutChain } from '@/lib/wallet/payout-chain';
import { runPayout } from '@/lib/wallet/payout-flow';
import type { PayoutStep } from '@/lib/wallet/payout-flow';
import { friendlyTxError } from '@/lib/wallet/tx-errors';
import type { FriendlyError } from '@/lib/wallet/tx-errors';

const STEP_TEXT: Record<PayoutStep, string> = {
  checking: 'Checking your wallet balance…',
  approving: 'Approve the total in your wallet…',
  waiting_for_approval: 'Waiting for the approval to be confirmed on QIE…',
  confirming: 'Preparing your batch…',
  sending: 'Confirm the batch in your wallet…',
  reporting: 'Recording your batch…',
};

/**
 * Step 3: sign. ONE approval of exactly total + fees, then ONE `batchPayout` transaction that pays every line or none.
 * Everything signed comes from the server's record of the batch (`tx`), never from the table the person saw. The wallet
 * must be one of the organization's linked wallets (the indexer matches the sender). This ends at "Confirming on QIE":
 * only the indexer completes a line or the batch.
 */
export function BatchSign({
  batch,
  tx,
  linkedWallets,
  payoutFeeBps,
  onSent,
  onCancel,
  cancelling,
}: {
  batch: BatchView;
  tx: BatchTxView;
  linkedWallets: string[];
  payoutFeeBps: number;
  onSent: (detail: BatchDetailView) => void;
  onCancel: () => void;
  cancelling: boolean;
}) {
  const net = useWalletConnection(); // the one wallet connection every screen reads
  const { address, disconnect } = net;
  const publicClient = usePublicClient();
  const { data: walletClient } = useWalletClient();
  const [running, setRunning] = useState<PayoutStep | null>(null);
  const [failure, setFailure] = useState<FriendlyError | null>(null);
  const networkFee = useNetworkFee('batch', tx.refs.length);

  const ready = net.onChain && net.chainId === tx.chainId;
  const linked =
    address !== undefined && linkedWallets.some((w) => w.toLowerCase() === address.toLowerCase());

  async function send() {
    if (!publicClient || !walletClient || !address) return;
    setFailure(null);
    setRunning('checking');
    let latest: BatchDetailView | null = null;
    try {
      await runPayout({
        chain: createPayoutChain(publicClient, walletClient),
        tx: {
          method: 'batch',
          ref: tx.batchRef,
          router: tx.router,
          token: tx.token,
          recipient: '',
          amountUnits: BigInt(tx.total.units),
          senderPaysUnits: BigInt(tx.senderPays.units),
          lines: {
            refs: tx.refs,
            recipients: tx.recipients,
            amounts: tx.amounts.map((a) => BigInt(a)),
          },
        },
        account: address,
        report: async (txHash) => {
          latest = await api.post<BatchDetailView>(`/api/v1/batches/${batch.id}/submitted`, {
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
    <Card as="section" className="space-y-5">
      <div>
        <CardTitle>Sign and send</CardTitle>
        <p className="mt-1 text-body text-text-muted">
          <strong className="text-text">{batch.name}</strong>: {tx.refs.length} payment
          {tx.refs.length === 1 ? '' : 's'} in one transaction. Either all of them go through or
          none do.
        </p>
      </div>

      <FeeBreakdown
        kind="payout"
        amountUnits={BigInt(tx.total.units)}
        feeUnits={BigInt(tx.fee.units)}
        feeBps={payoutFeeBps}
        netUnits={BigInt(tx.senderPays.units)}
        networkFeeDisplay={networkFee?.display}
        networkFeeSource={networkFee?.source}
      />
      <p className="text-caption text-text-muted">
        Your wallet asks twice: first to approve exactly {tx.senderPays.display} USD (the total and
        the fees), then to send the batch.
      </p>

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
            This wallet ({shortAddress(address ?? '')}) is not linked to your account. A batch must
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
            className="underline underline-offset-2"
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
          Cancel batch
        </Button>
        <Button
          full={false}
          size="lg"
          busy={running !== null}
          disabled={!ready || !linked || !walletClient || failure?.txHash !== undefined}
          onClick={() => void send()}
        >
          {failure?.kind === 'rejected' ? 'Try again' : 'Approve and send batch'}
        </Button>
      </div>
    </Card>
  );
}
