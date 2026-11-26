'use client';

import { useEffect, useState } from 'react';
import { PaymentTimeline, stepsForStatus } from '@/components/app/payment-timeline';
import { StatusBadge } from '@/components/app/status-badge';
import type { PaymentStatus } from '@/components/app/status-badge';
import { TxLink } from '@/components/app/tx-link';
import { ButtonLink } from '@/components/ui/button-link';
import { Alert, Button } from '@/components/ui/primitives';
import { api } from '@/lib/api-client';
import type { PaymentDetailView } from '@/lib/api';

const POLL_MS = 3000;

/**
 * The end of the send flow: the transaction was sent and recorded. Status stays "Confirming on QIE" until the
 * indexer confirms it (M6); this screen polls every 3 seconds so it updates by itself when that happens.
 */
export function SendDone({
  initial,
  onAnother,
}: {
  initial: PaymentDetailView;
  onAnother: () => void;
}) {
  const [payment, setPayment] = useState(initial);
  const settling = payment.status === 'SETTLING';

  useEffect(() => {
    if (!settling) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const next = await api.get<PaymentDetailView>(`/api/v1/payments/${payment.id}`);
        if (!cancelled) setPayment(next);
      } catch {
        // The next poll tries again.
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [settling, payment.id]);

  const status = payment.status as PaymentStatus;
  return (
    <div className="space-y-5">
      <div className="space-y-2" aria-live="polite">
        <Alert tone={status === 'COMPLETED' ? 'success' : 'info'}>
          {status === 'COMPLETED'
            ? 'Payment completed.'
            : "Payment sent. We're confirming it on QIE. This usually takes a few seconds."}
        </Alert>
        <StatusBadge status={status} />
      </div>
      <PaymentTimeline steps={stepsForStatus(status, payment.times)} />
      {payment.txHash ? <TxLink hash={payment.txHash} /> : null}
      <div className="flex flex-wrap gap-3 pt-2">
        <ButtonLink href="/app/payments" variant="secondary">
          View in payments
        </ButtonLink>
        <Button full={false} onClick={onAnother}>
          Send another payment
        </Button>
      </div>
    </div>
  );
}
