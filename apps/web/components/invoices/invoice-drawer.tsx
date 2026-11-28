'use client';

import { useEffect, useRef, useState } from 'react';
import { StatusBadge } from '@/components/app/status-badge';
import type { InvoiceStatus, PaymentStatus } from '@/components/app/status-badge';
import { TxLink } from '@/components/app/tx-link';
import { InvoicePaper } from '@/components/commerce/invoice-paper';
import { QrCode } from '@/components/commerce/qr-code';
import { CopyButton } from '@/components/ui/copy-button';
import { ErrorState } from '@/components/ui/empty-state';
import { Dialog, Drawer } from '@/components/ui/modal';
import { Alert, Button, TextareaField } from '@/components/ui/primitives';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage } from '@/lib/api-client';
import type { InvoiceDetailView } from '@/lib/api';
import { formatDateTimeUtc } from '@/lib/format';

const POLL_MS = 3000;

type Confirm = 'send' | 'cancel' | null;

function DrawerBody({
  invoiceId,
  onChanged,
}: {
  invoiceId: string;
  onChanged: (detail?: InvoiceDetailView) => void;
}) {
  const [invoice, setInvoice] = useState<InvoiceDetailView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<'send' | 'cancel' | 'duplicate' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const lastStatus = useRef<string | null>(null);

  const settling = invoice?.payments.some((p) => p.status === 'SETTLING') ?? false;

  useEffect(() => {
    let cancelled = false;
    const fetchIt = async () => {
      try {
        const next = await api.get<InvoiceDetailView>(`/api/v1/invoices/${invoiceId}`);
        if (cancelled) return;
        const becamePaid =
          lastStatus.current !== null && lastStatus.current !== 'PAID' && next.status === 'PAID';
        lastStatus.current = next.status;
        setInvoice(next);
        setError(null);
        if (becamePaid) onChanged(); // the list shows it PAID too
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    };
    if (!invoice) void fetchIt();
    // While a payment is "Confirming on QIE", watch it turn the invoice PAID.
    const timer = settling ? setInterval(() => void fetchIt(), POLL_MS) : undefined;
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `invoice` only matters through `settling`
  }, [invoiceId, settling]);

  async function run<T>(
    kind: 'send' | 'cancel' | 'duplicate',
    action: () => Promise<T>,
  ): Promise<T | null> {
    setBusy(kind);
    setActionError(null);
    try {
      return await action();
    } catch (e) {
      setActionError(errorMessage(e));
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    const next = await run('send', () =>
      api.post<InvoiceDetailView>(`/api/v1/invoices/${invoiceId}/send`, {
        ...(message.trim() ? { message: message.trim() } : {}),
      }),
    );
    if (!next) return;
    setInvoice(next);
    setConfirm(null);
    setMessage('');
    setNotice(`Sent to ${next.customer.email ?? 'the customer'}.`);
    onChanged();
  }

  async function cancel() {
    const next = await run('cancel', () =>
      api.post<InvoiceDetailView>(`/api/v1/invoices/${invoiceId}/cancel`, {}),
    );
    if (!next) return;
    setInvoice(next);
    setConfirm(null);
    onChanged();
  }

  async function duplicate() {
    const copy = await run('duplicate', () =>
      api.post<InvoiceDetailView>(
        `/api/v1/invoices/${invoiceId}/duplicate`,
        {},
        { idempotent: true },
      ),
    );
    if (copy) onChanged(copy);
  }

  if (error && !invoice) return <ErrorState description={error} />;
  if (!invoice) {
    return (
      <div role="status" aria-busy="true" aria-label="Loading invoice" className="space-y-4">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-10" />
        <Skeleton className="h-80" />
      </div>
    );
  }

  const status = invoice.status as InvoiceStatus;
  const open = status !== 'PAID' && status !== 'CANCELLED';
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusBadge kind="invoice" status={status} />
        <span className="text-caption text-text-muted">{invoice.customer.name}</span>
      </div>

      {notice ? <Alert tone="success">{notice}</Alert> : null}
      {actionError ? <Alert>{actionError}</Alert> : null}
      {settling ? (
        <Alert tone="info">
          A payment was sent. We are confirming it on QIE. This usually takes a few seconds.
        </Alert>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {open ? (
          <Button full={false} onClick={() => setConfirm('send')}>
            {status === 'DRAFT' ? 'Send to customer' : 'Resend email'}
          </Button>
        ) : null}
        <a
          href={`/api/v1/invoices/${invoice.id}/pdf`}
          className="inline-flex h-10 items-center justify-center rounded-button border border-border-strong bg-surface px-4 text-body font-semibold text-text transition-colors hover:bg-surface-2"
        >
          Download PDF
        </a>
        <Button
          full={false}
          variant="secondary"
          busy={busy === 'duplicate'}
          onClick={() => void duplicate()}
        >
          Duplicate
        </Button>
        {open ? (
          <Button full={false} variant="secondary" onClick={() => setConfirm('cancel')}>
            Cancel invoice
          </Button>
        ) : null}
      </div>

      {invoice.publicUrl ? (
        <section aria-labelledby="pay-link" className="space-y-2">
          <h3 id="pay-link" className="text-h3 font-semibold text-text">
            Payment link
          </h3>
          <p className="flex items-center gap-1 break-all text-caption text-text-muted">
            <span>{invoice.publicUrl}</span>
            <CopyButton value={invoice.publicUrl} label="payment link" />
          </p>
          <Button full={false} variant="secondary" onClick={() => setShowQr((v) => !v)}>
            {showQr ? 'Hide QR code' : 'Show QR code'}
          </Button>
          {showQr ? (
            <QrCode value={invoice.publicUrl} label="QR code for this invoice's payment link" />
          ) : null}
        </section>
      ) : (
        <p className="text-caption text-text-muted">
          The payment link appears here once the invoice is sent.
        </p>
      )}

      <InvoicePaper paper={invoice} />

      <section aria-labelledby="history" className="space-y-2">
        <h3 id="history" className="text-h3 font-semibold text-text">
          History
        </h3>
        <ol className="space-y-1 text-body">
          {invoice.timeline.map((step) => (
            <li key={step.label} className="flex justify-between gap-4">
              <span>{step.label}</span>
              <span className="text-text-muted">{formatDateTimeUtc(step.at)}</span>
            </li>
          ))}
        </ol>
      </section>

      {invoice.payments.length > 0 ? (
        <section aria-labelledby="payments" className="space-y-3">
          <h3 id="payments" className="text-h3 font-semibold text-text">
            Payments
          </h3>
          <ul className="divide-y divide-border">
            {invoice.payments.map((p) => (
              <li key={p.id} className="space-y-1 py-2">
                <div className="flex items-center justify-between gap-3">
                  <StatusBadge status={p.status as PaymentStatus} />
                  <span className="t-amount">{p.amount.display} USD</span>
                </div>
                {p.txHash ? <TxLink hash={p.txHash} /> : null}
                {p.status === 'COMPLETED' ? (
                  <a
                    href={`/r/${p.id}`}
                    className="text-body font-medium text-brand-600 underline underline-offset-4"
                  >
                    View receipt
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Dialog
        open={confirm === 'send'}
        onClose={() => setConfirm(null)}
        title={status === 'DRAFT' ? 'Send this invoice?' : 'Resend this invoice?'}
        description={`We email ${invoice.customer.email ?? 'the customer'} a link where they can pay.`}
        footer={
          <>
            <Button full={false} variant="secondary" onClick={() => setConfirm(null)}>
              Not yet
            </Button>
            <Button full={false} busy={busy === 'send'} onClick={() => void send()}>
              {status === 'DRAFT' ? 'Send invoice' : 'Resend'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <TextareaField
            label="Message (optional)"
            hint="Shown above the invoice in the email."
            maxLength={1000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          {actionError ? <Alert>{actionError}</Alert> : null}
        </div>
      </Dialog>

      <Dialog
        open={confirm === 'cancel'}
        onClose={() => setConfirm(null)}
        title="Cancel this invoice?"
        description="The customer’s link stops working. Money already sent is not affected."
        footer={
          <>
            <Button full={false} variant="secondary" onClick={() => setConfirm(null)}>
              Keep it
            </Button>
            <Button
              full={false}
              variant="destructive"
              busy={busy === 'cancel'}
              onClick={() => void cancel()}
            >
              Cancel invoice
            </Button>
          </>
        }
      >
        {actionError ? (
          <Alert>{actionError}</Alert>
        ) : (
          <p className="text-body text-text-muted">You can duplicate it later to bill again.</p>
        )}
      </Dialog>
    </div>
  );
}

/** The detail Drawer of an invoice (opened from the list); `key` resets it when another invoice is chosen. */
export function InvoiceDrawer({
  invoiceId,
  onClose,
  onChanged,
}: {
  invoiceId: string | null;
  onClose: () => void;
  onChanged: (detail?: InvoiceDetailView) => void;
}) {
  return (
    <Drawer
      open={invoiceId !== null}
      onClose={onClose}
      title="Invoice"
      description="The invoice as your customer sees it, and what you can do with it."
    >
      {invoiceId ? (
        <DrawerBody key={invoiceId} invoiceId={invoiceId} onChanged={onChanged} />
      ) : null}
    </Drawer>
  );
}
