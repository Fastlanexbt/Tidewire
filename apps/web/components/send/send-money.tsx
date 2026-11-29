'use client';

import { useState } from 'react';
import { ConfirmationPanel } from '@/components/app/confirmation-panel';
import type { ConfirmationCheck } from '@/components/app/confirmation-panel';
import { FeeBreakdown } from '@/components/app/fee-breakdown';
import { PageHeader } from '@/components/app/page-header';
import { useNetworkFee } from '@/components/app/use-network-fee';
import { SendDone } from '@/components/payments/send-done';
import { SignStep } from '@/components/payments/send-sign';
import { Card } from '@/components/ui/card';
import { Alert, Button } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api-client';
import type { PaymentDetailView, PaymentView, RecipientView, TxParamsView } from '@/lib/api';
import { shortAddress } from '@/lib/format';
import { useWalletNetwork } from '@/lib/wallet/use-wallet-network';
import { AmountStep } from './amount-step';
import { RecipientStep } from './recipient-step';
import type { ResolvedRecipient } from './recipient-step';

type Step = 'to' | 'amount' | 'review' | 'sign' | 'done';
const STEPS: { id: Step; label: string }[] = [
  { id: 'to', label: 'To' },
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

export interface SendConfig {
  chainId: number;
  tokenAddress: string;
  tokenSymbol: string;
  /** The router's payout fee, in basis points (0 by default). */
  payoutFeeBps: number;
}

/**
 * /send (Individual): to → amount → review → sign → done. It is the Business send flow with a different front door: the
 * first step turns a @handle or address into a saved Recipient, and from there every call is the existing payout path
 * (quote, create, sign with the same SignStep, report, status). Nothing is created until the person confirms the review.
 */
export function SendMoney({
  config,
  linkedWallets,
}: {
  config: SendConfig;
  /** The addresses of the person's verified wallets: the only ones that may sign, and never a valid destination. */
  linkedWallets: string[];
}) {
  const [step, setStep] = useState<Step>('to');
  const [resolved, setResolved] = useState<ResolvedRecipient | null>(null);
  const [amountText, setAmountText] = useState('');
  const [amountUnits, setAmountUnits] = useState<bigint | null>(null);
  const [note, setNote] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const [sent, setSent] = useState<PaymentDetailView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const networkFee = useNetworkFee('payout');
  const net = useWalletNetwork();
  const recipient: RecipientView | null = resolved?.recipient ?? null;

  function reset() {
    setStep('to');
    setResolved(null);
    setAmountText('');
    setAmountUnits(null);
    setNote('');
    setQuote(null);
    setCreated(null);
    setSent(null);
    setError(null);
  }

  async function toReview() {
    if (!recipient) return;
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
          { recipientId: recipient.id, amount: amountText, description: note },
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

  /** The checks before the wallet is asked to sign, each computed from the server's record against what the person chose. */
  function checksFor(c: Created): ConfirmationCheck[] {
    const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    return [
      {
        label: 'The recipient is the wallet you chose',
        ok: recipient !== null && sameAddress(c.tx.recipient, recipient.walletAddress),
        detail: 'The payment points at a different wallet than the one you chose.',
      },
      {
        label: 'The amount is what you entered',
        ok: amountUnits !== null && BigInt(c.tx.amountUnits) === amountUnits,
        detail: 'The amount on the payment is not the amount you entered.',
      },
      {
        label: `The token is ${config.tokenSymbol}`,
        ok: sameAddress(c.tx.token, config.tokenAddress),
        detail: 'The payment is in a different token than expected.',
      },
      {
        label: `The network is ${net.networkName}`,
        ok: c.tx.chainId === config.chainId,
        detail: 'The payment is for a different network than expected.',
      },
      {
        label: 'The recipient is not one of your own wallets',
        ok: !linkedWallets.some((w) => sameAddress(w, c.tx.recipient)),
        detail: 'You cannot send money to yourself.',
      },
    ];
  }

  const index = STEPS.findIndex((s) => s.id === (step === 'done' ? 'sign' : step));
  const checks = created ? checksFor(created) : [];
  const allPass = checks.every((c) => c.ok);
  return (
    <div className="mx-auto max-w-[35rem] space-y-6">
      <PageHeader
        eyebrow="Send"
        title="Send money"
        description="Pay anyone with a @handle or a wallet address. You see the fee before you confirm."
      />

      <ol aria-label="Steps" className="flex gap-2">
        {STEPS.map((s, i) => (
          <li
            key={s.id}
            aria-current={i === index ? 'step' : undefined}
            className={`min-w-0 flex-1 border-t-2 pt-2 text-caption font-medium ${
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

        {step === 'to' ? (
          <RecipientStep
            onResolved={(r) => {
              setResolved(r);
              setError(null);
              setStep('amount');
            }}
          />
        ) : null}

        {step === 'amount' && recipient ? (
          <AmountStep
            recipientName={recipient.name}
            recipientAddress={recipient.walletAddress}
            tokenAddress={config.tokenAddress}
            tokenSymbol={config.tokenSymbol}
            feeBps={config.payoutFeeBps}
            amountText={amountText}
            amountUnits={amountUnits}
            note={note}
            busy={busy}
            onAmount={(text, units) => {
              setAmountText(text);
              setAmountUnits(units);
            }}
            onNote={setNote}
            onBack={() => setStep('to')}
            onContinue={() => void toReview()}
          />
        ) : null}

        {step === 'review' && recipient && quote ? (
          <div className="space-y-5">
            <h2 className="text-h2 font-semibold text-text">Review</h2>
            <div className="rounded-card border border-border p-4 text-body">
              <p className="t-caption text-text-muted">Sending to</p>
              <p className="break-words font-medium text-text">{recipient.name}</p>
              <p className="break-all font-mono text-caption text-text-muted">
                {recipient.walletAddress}
              </p>
              {note ? <p className="mt-2 break-words text-text-muted">{note}</p> : null}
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
              Payments on QIE cannot be undone. Check the recipient before you continue.
            </Alert>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              <Button
                full={false}
                variant="secondary"
                className="w-full sm:w-auto"
                onClick={() => setStep('amount')}
              >
                Back
              </Button>
              <Button
                full={false}
                className="w-full sm:w-auto"
                busy={busy}
                onClick={() => void toSign()}
              >
                Continue to sign
              </Button>
            </div>
          </div>
        ) : null}

        {step === 'sign' && created && recipient ? (
          <div className="space-y-5">
            <ConfirmationPanel
              rows={[
                { label: 'To', value: <span className="break-words">{recipient.name}</span> },
                {
                  label: 'Wallet',
                  value: (
                    <span className="font-mono text-caption">
                      {shortAddress(created.tx.recipient)}
                    </span>
                  ),
                },
                { label: 'Network', value: net.networkName },
              ]}
              checks={checks}
            />
            {allPass ? (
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
            ) : (
              <Alert>
                A check failed, so nothing will be signed. Cancel this payment and start again.
              </Alert>
            )}
            {!allPass ? (
              <Button
                full={false}
                variant="secondary"
                busy={busy}
                onClick={() => void cancelCreated()}
              >
                Cancel payment
              </Button>
            ) : null}
          </div>
        ) : null}

        {step === 'done' && sent ? (
          <SendDone
            initial={sent}
            onAnother={reset}
            viewHref="/app/history?filter=sent"
            viewLabel="View in history"
            anotherLabel="Send another"
          />
        ) : null}
      </Card>
    </div>
  );
}
