'use client';

import { useEffect, useRef, useState } from 'react';
import { ConfirmStatus } from '@/components/app/confirm-status';
import { PaymentTimeline, stepsForStatus } from '@/components/app/payment-timeline';
import type { PaymentStatus } from '@/components/app/status-badge';
import { TxLink } from '@/components/app/tx-link';
import { ButtonLink } from '@/components/ui/button-link';
import { Button } from '@/components/ui/primitives';
import type { PaymentDetailView } from '@/lib/api';
import { describeConfirmation, isConfirming } from '@/lib/confirm/describe';
import { useTxConfirmation } from '@/lib/confirm/use-confirmation';
import type { ConfirmResponse } from '@/lib/confirm/use-confirmation';
import { failureText, shortAddress } from '@/lib/format';
import { refreshWalletBalances } from '@/lib/wallet/balances/use-wallet-balances';

interface PaymentConfirmResponse extends ConfirmResponse {
  payment: PaymentDetailView;
}

/**
 * The end of the send flow: the transaction was sent and recorded. While it is "Confirming on QIE" this screen asks the
 * server every 2 seconds where the transaction is; the server reads the chain itself, shows how many of the 3 confirmations
 * are in, and applies the chain's own event once they are (CLAUDE.md rule 4). Nothing here decides that a payment completed:
 * the screen shows what the server last said.
 */
export function SendDone({
  initial,
  onAnother,
  viewHref = '/app/payments',
  viewLabel = 'Done',
  anotherLabel = 'Send another payment',
}: {
  initial: PaymentDetailView;
  onAnother: () => void;
  /** Where "Done" goes: the Business payments list by default; an Individual's history for the Send page. */
  viewHref?: string;
  viewLabel?: string;
  anotherLabel?: string;
}) {
  const [payment, setPayment] = useState(initial);
  const confirming = isConfirming(payment.status);

  const { progress, elapsedMs } = useTxConfirmation<PaymentConfirmResponse>({
    url: `/api/v1/payments/${payment.id}/confirm`,
    active: confirming,
    onResult: (response) => setPayment(response.payment),
  });

  // The money has moved and the chain has the last word: read every balance on screen once more when it completes.
  const wasConfirming = useRef(confirming);
  useEffect(() => {
    if (wasConfirming.current && !confirming) refreshWalletBalances();
    wasConfirming.current = confirming;
  }, [confirming]);

  const status = payment.status as PaymentStatus;
  const view = describeConfirmation({ status, progress, elapsedMs });
  const failure =
    view.phase === 'failed' || view.phase === 'review'
      ? failureText(payment.failureCode, payment.failureMessage)
      : null;
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-card border border-border bg-surface px-4 py-3 text-body">
        <dt className="text-text-muted">Amount</dt>
        <dd className="text-right font-semibold text-text">
          {payment.amount.display} {payment.tokenSymbol}
        </dd>
        <dt className="text-text-muted">To</dt>
        <dd className="min-w-0 truncate text-right text-text">
          {payment.recipient?.name ??
            payment.counterparty ??
            shortAddress(payment.beneficiaryAddress)}
        </dd>
      </dl>
      <ConfirmStatus view={view} txHash={payment.txHash} failure={failure} />
      <PaymentTimeline steps={stepsForStatus(status, payment.times)} />
      {payment.txHash && view.phase === 'confirming' && !view.slow ? (
        <p className="text-body">
          <TxLink hash={payment.txHash} />
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3 pt-2">
        <ButtonLink href={viewHref} className="w-full sm:w-auto">
          {viewLabel}
        </ButtonLink>
        <Button full={false} variant="secondary" className="w-full sm:w-auto" onClick={onAnother}>
          {anotherLabel}
        </Button>
      </div>
    </div>
  );
}
