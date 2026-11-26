'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { PaymentTimeline, stepsForStatus } from '@/components/app/payment-timeline';
import { formatBps } from '@/components/app/fee-breakdown';
import { StatusBadge } from '@/components/app/status-badge';
import type { PaymentStatus } from '@/components/app/status-badge';
import { TxLink } from '@/components/app/tx-link';
import { CopyButton } from '@/components/ui/copy-button';
import { ErrorState } from '@/components/ui/empty-state';
import { Dialog, Drawer } from '@/components/ui/modal';
import { Alert, Button } from '@/components/ui/primitives';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage } from '@/lib/api-client';
import type { PaymentDetailView } from '@/lib/api';
import { failureText, formatDateTimeUtc, shortAddress } from '@/lib/format';

const POLL_MS = 3000;
const CANCELLABLE = new Set(['DRAFT', 'PENDING_APPROVAL', 'AWAITING_FUNDING']);

/** The money rows of a payment: what the recipient gets, the fee, and what the sender paid. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="text-text-muted">{label}</dt>
      <dd className="text-right text-text">{children}</dd>
    </div>
  );
}

const usd = (display: string) => <span className="t-amount">{display} USD</span>;

function DrawerBody({
  paymentId,
  onChanged,
}: {
  paymentId: string;
  onChanged: (payment: PaymentDetailView) => void;
}) {
  const [payment, setPayment] = useState<PaymentDetailView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const settling = payment?.status === 'SETTLING';

  // Load once, then poll every 3 s while the payment is "Confirming on QIE" (PAYMENT_ENGINE §3 live status).
  useEffect(() => {
    let cancelled = false;
    const fetchIt = async () => {
      try {
        const next = await api.get<PaymentDetailView>(`/api/v1/payments/${paymentId}`);
        if (cancelled) return;
        setPayment(next);
        setError(null);
        onChanged(next);
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    };
    if (!payment) void fetchIt();
    const timer = settling ? setInterval(() => void fetchIt(), POLL_MS) : undefined;
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `payment` only matters through `settling`
  }, [paymentId, settling]);

  async function cancel() {
    setCancelBusy(true);
    setCancelError(null);
    try {
      const next = await api.post<PaymentDetailView>(`/api/v1/payments/${paymentId}/cancel`, {});
      setPayment(next);
      onChanged(next);
      setCancelOpen(false);
    } catch (e) {
      setCancelError(errorMessage(e));
    } finally {
      setCancelBusy(false);
    }
  }

  if (error && !payment) return <ErrorState description={error} />;
  if (!payment) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading payment" className="space-y-4">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-24" />
        <Skeleton className="h-32" />
      </div>
    );
  }

  const status = payment.status as PaymentStatus;
  const why = failureText(payment.failureCode, payment.failureMessage);
  const isOut = payment.direction === 'OUT';
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusBadge status={status} />
        <span className="text-caption text-text-muted">
          Created {formatDateTimeUtc(payment.createdAt)}
        </span>
      </div>

      {status === 'SETTLING' ? (
        <Alert tone="info">
          Payment sent. We are confirming it on QIE. This usually takes a few seconds.
        </Alert>
      ) : null}
      {why && ['FAILED', 'EXPIRED', 'CANCELLED', 'UNDER_REVIEW'].includes(status) ? (
        <Alert tone={status === 'UNDER_REVIEW' ? 'warning' : 'danger'}>{why}</Alert>
      ) : null}

      <dl className="divide-y divide-border text-body">
        <Row label={isOut ? 'To' : 'From'}>{payment.recipient?.name ?? 'Unknown'}</Row>
        <Row label="Wallet">
          <span className="inline-flex items-center gap-1">
            <span className="font-mono text-caption" title={payment.beneficiaryAddress}>
              {shortAddress(payment.beneficiaryAddress)}
            </span>
            <CopyButton value={payment.beneficiaryAddress} label="wallet address" />
          </span>
        </Row>
        {payment.description ? <Row label="Description">{payment.description}</Row> : null}
        <Row label={isOut ? 'Recipient receives' : 'Amount'}>{usd(payment.amount.display)}</Row>
        <Row label={`Tidewire fee (${formatBps(payment.feeBps)})`}>{usd(payment.fee.display)}</Row>
        <Row label={isOut ? 'You pay' : 'You receive'}>
          <strong>{usd(payment.net.display)}</strong>
        </Row>
      </dl>

      <section aria-labelledby="progress" className="space-y-3">
        <h3 id="progress" className="text-h3 font-semibold text-text">
          Progress
        </h3>
        <PaymentTimeline steps={stepsForStatus(status, payment.times)} />
      </section>

      {payment.txHash ? (
        <section aria-labelledby="txid" className="space-y-2">
          <h3 id="txid" className="text-h3 font-semibold text-text">
            Transaction ID
          </h3>
          <TxLink hash={payment.txHash} />
        </section>
      ) : null}

      {isOut && CANCELLABLE.has(status) ? (
        <div className="border-t border-border pt-4">
          <Button full={false} variant="secondary" onClick={() => setCancelOpen(true)}>
            Cancel payment
          </Button>
          <p className="mt-2 text-caption text-text-muted">
            This payment has not been signed in a wallet yet, so cancelling costs nothing.
          </p>
        </div>
      ) : null}

      <Dialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this payment?"
        description="Nothing has been sent from your wallet."
        footer={
          <>
            <Button full={false} variant="secondary" onClick={() => setCancelOpen(false)}>
              Keep it
            </Button>
            <Button
              full={false}
              variant="destructive"
              busy={cancelBusy}
              onClick={() => void cancel()}
            >
              Cancel payment
            </Button>
          </>
        }
      >
        {cancelError ? (
          <Alert>{cancelError}</Alert>
        ) : (
          <p className="text-body text-text-muted">You can create a new payment any time.</p>
        )}
      </Dialog>
    </div>
  );
}

/** The detail Drawer of a payment (opened from the list); `key` resets it when another payment is chosen. */
export function PaymentDrawer({
  paymentId,
  onClose,
  onChanged,
}: {
  paymentId: string | null;
  onClose: () => void;
  onChanged: (payment: PaymentDetailView) => void;
}) {
  return (
    <Drawer
      open={paymentId !== null}
      onClose={onClose}
      title="Payment details"
      description="Status, amounts and progress."
    >
      {paymentId ? (
        <DrawerBody key={paymentId} paymentId={paymentId} onChanged={onChanged} />
      ) : null}
    </Drawer>
  );
}
