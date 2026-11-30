'use client';

import { useState } from 'react';
import { FeeBreakdown } from '@/components/app/fee-breakdown';
import { PageHeader } from '@/components/app/page-header';
import { WalletBalances } from '@/components/wallet/wallet-balances';
import { useNetworkFee } from '@/components/app/use-network-fee';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/modal';
import { MoneyInput } from '@/components/ui/money-input';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { RecipientForm } from '@/components/recipients/recipient-form';
import { api, errorMessage } from '@/lib/api-client';
import type { PaymentDetailView, PaymentView, RecipientView, TxParamsView } from '@/lib/api';
import { shortAddress } from '@/lib/format';
import { SendDone } from './send-done';
import { SignStep } from './send-sign';

type Step = 'recipient' | 'amount' | 'review' | 'sign' | 'done';
const STEPS: { id: Step; label: string }[] = [
  { id: 'recipient', label: 'Recipient' },
  { id: 'amount', label: 'Amount' },
  { id: 'review', label: 'Review' },
  { id: 'sign', label: 'Sign' },
];

interface Quote {
  amount: { units: string };
  fee: { units: string };
  senderPays: { units: string };
  feeBps: number;
}
interface Created {
  payment: PaymentView;
  tx: TxParamsView;
}

/**
 * /app/payments/new (DESIGN_SYSTEM §5): recipient → amount → review (with the fee) → sign → live status, in one
 * card. Nothing is created on the server until the person confirms the review; the amounts on screen after that
 * come from the server's record. The approval flow is after the hackathon (a single-member org never needs it).
 */
export function SendPayment({
  recipients: initialRecipients,
  linkedWallets,
  initialRecipientId,
}: {
  recipients: RecipientView[];
  linkedWallets: string[];
  initialRecipientId?: string;
}) {
  const [recipients, setRecipients] = useState(initialRecipients);
  const preselected = initialRecipients.find((r) => r.id === initialRecipientId) ?? null;
  const [step, setStep] = useState<Step>(preselected ? 'amount' : 'recipient');
  const [recipient, setRecipient] = useState<RecipientView | null>(preselected);
  const [filter, setFilter] = useState('');
  const [adding, setAdding] = useState(false);
  const [amountText, setAmountText] = useState('');
  const [amountUnits, setAmountUnits] = useState<bigint | null>(null);
  const [description, setDescription] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const [sent, setSent] = useState<PaymentDetailView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The QIE Oracle estimate in USD: absent (not even a placeholder) whenever it cannot be trusted.
  const networkFee = useNetworkFee('payout');

  const visible = recipients.filter((r) => {
    const q = filter.trim().toLowerCase();
    return (
      q === '' || r.name.toLowerCase().includes(q) || r.walletAddress.toLowerCase().includes(q)
    );
  });

  function reset() {
    setStep('recipient');
    setRecipient(null);
    setAmountText('');
    setAmountUnits(null);
    setDescription('');
    setQuote(null);
    setCreated(null);
    setSent(null);
    setError(null);
  }

  async function toReview() {
    if (!recipient || amountUnits === null) return;
    setBusy(true);
    setError(null);
    try {
      setQuote(
        await api.post<Quote>('/api/v1/payments/quote', {
          recipientId: recipient.id,
          amount: amountText,
        }),
      );
      setStep('review');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function toSign() {
    if (!recipient) return;
    setBusy(true);
    setError(null);
    try {
      setCreated(
        await api.post<Created>(
          '/api/v1/payments',
          { recipientId: recipient.id, amount: amountText, description },
          { idempotent: true },
        ),
      );
      setStep('sign');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function cancelCreated() {
    if (!created) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/v1/payments/${created.payment.id}/cancel`, {});
      setCreated(null);
      setStep('review');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const index = STEPS.findIndex((s) => s.id === (step === 'done' ? 'sign' : step));
  return (
    <div className="mx-auto max-w-[35rem] space-y-6">
      <PageHeader
        eyebrow="Payouts"
        title="Send payment"
        description="Pay one recipient in digital dollars. You see the fee before you confirm."
      />

      {/* The same QIE and QUSDC balances every screen shows (one shared hook). */}
      <WalletBalances variant="list" />

      <ol aria-label="Steps" className="flex gap-2">
        {STEPS.map((s, i) => (
          <li
            key={s.id}
            aria-current={i === index ? 'step' : undefined}
            className={`flex-1 border-t-2 pt-2 text-caption font-medium ${
              i <= index ? 'border-brand-600 text-text' : 'border-border-strong text-text-muted'
            }`}
          >
            <span className="t-amount mr-1">{i + 1}.</span>
            {s.label}
          </li>
        ))}
      </ol>

      <Card>
        {error ? (
          <div className="mb-4">
            <Alert>{error}</Alert>
          </div>
        ) : null}

        {step === 'recipient' ? (
          <div className="space-y-4">
            <h2 className="text-h2 font-semibold text-text">Who are you paying?</h2>
            {recipients.length > 0 ? (
              <>
                <TextField
                  label="Search recipients"
                  type="search"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                <ul className="max-h-80 divide-y divide-border overflow-auto rounded-card border border-border">
                  {visible.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setRecipient(r);
                          setStep('amount');
                        }}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-surface-2"
                      >
                        <span className="font-medium text-text">{r.name}</span>
                        <span className="font-mono text-caption text-text-muted">
                          {shortAddress(r.walletAddress)}
                        </span>
                      </button>
                    </li>
                  ))}
                  {visible.length === 0 ? (
                    <li className="px-4 py-3 text-body text-text-muted">No recipient matches.</li>
                  ) : null}
                </ul>
              </>
            ) : (
              <p className="text-body text-text-muted">
                You have no recipients yet. Add the person or company you want to pay.
              </p>
            )}
            <Button full={false} variant="secondary" onClick={() => setAdding(true)}>
              Add new recipient
            </Button>
          </div>
        ) : null}

        {step === 'amount' && recipient ? (
          <form
            className="space-y-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void toReview();
            }}
          >
            <h2 className="text-h2 font-semibold text-text">How much?</h2>
            <p className="text-body text-text-muted">
              To <strong className="text-text">{recipient.name}</strong>
              {' · '}
              <span className="font-mono text-caption">
                {shortAddress(recipient.walletAddress)}
              </span>
            </p>
            <MoneyInput
              label="Amount"
              required
              value={amountText}
              onChange={(text, units) => {
                setAmountText(text);
                setAmountUnits(units);
              }}
              hint="The recipient receives this amount. The fee is added on top."
            />
            <TextField
              label="Description (optional)"
              maxLength={200}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              hint="Only you see this, in your payments list."
            />
            <div className="flex justify-between gap-3 pt-2">
              <Button
                type="button"
                full={false}
                variant="secondary"
                onClick={() => setStep('recipient')}
              >
                Back
              </Button>
              <Button type="submit" full={false} busy={busy} disabled={amountUnits === null}>
                Review payment
              </Button>
            </div>
          </form>
        ) : null}

        {step === 'review' && recipient && quote ? (
          <div className="space-y-5">
            <h2 className="text-h2 font-semibold text-text">Review</h2>
            <div className="rounded-card border border-border p-4 text-body">
              <p className="t-caption text-text-muted">Paying</p>
              <p className="font-medium text-text">{recipient.name}</p>
              <p className="font-mono text-caption text-text-muted break-all">
                {recipient.walletAddress}
              </p>
              {description ? <p className="mt-2 text-text-muted">{description}</p> : null}
            </div>
            <FeeBreakdown
              kind="payout"
              amountUnits={BigInt(quote.amount.units)}
              feeUnits={BigInt(quote.fee.units)}
              feeBps={quote.feeBps}
              netUnits={BigInt(quote.senderPays.units)}
              networkFeeDisplay={networkFee?.display}
              networkFeeSource={networkFee?.source}
            />
            <Alert tone="info">
              Payments on QIE cannot be undone. Check the wallet address with the recipient.
            </Alert>
            <div className="flex justify-between gap-3">
              <Button full={false} variant="secondary" onClick={() => setStep('amount')}>
                Back
              </Button>
              <Button full={false} busy={busy} onClick={() => void toSign()}>
                Continue to sign
              </Button>
            </div>
          </div>
        ) : null}

        {step === 'sign' && created ? (
          <SignStep
            payment={created.payment}
            tx={created.tx}
            linkedWallets={linkedWallets}
            cancelling={busy}
            onCancel={() => void cancelCreated()}
            onSent={(detail) => {
              setSent(detail);
              setStep('done');
            }}
          />
        ) : null}

        {step === 'done' && sent ? <SendDone initial={sent} onAnother={reset} /> : null}
      </Card>

      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        title="Add recipient"
        description="Who you pay, and the wallet that receives the money."
      >
        {adding ? (
          <RecipientForm
            onCancel={() => setAdding(false)}
            onSaved={(saved) => {
              setRecipients((current) => [...current, saved]);
              setRecipient(saved);
              setAdding(false);
              setStep('amount');
            }}
          />
        ) : null}
      </Dialog>
    </div>
  );
}
