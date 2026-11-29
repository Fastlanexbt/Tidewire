'use client';

import { useState } from 'react';
import { ConfirmationPanel } from '@/components/app/confirmation-panel';
import type { ConfirmationCheck } from '@/components/app/confirmation-panel';
import { FeeBreakdown } from '@/components/app/fee-breakdown';
import { useNetworkFee } from '@/components/app/use-network-fee';
import { SendDone } from '@/components/payments/send-done';
import { SignStep } from '@/components/payments/send-sign';
import { Alert, Button } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api-client';
import type { PaymentDetailView, PaymentView, RecipientView, TxParamsView } from '@/lib/api';
import { shortAddress } from '@/lib/format';
import { useWalletNetwork } from '@/lib/wallet/use-wallet-network';
import { SendForm } from './send-form';
import type { SendMode } from './send-modes';

type Step = 'form' | 'review' | 'sign' | 'done';
const STEPS: { id: Step; label: string }[] = [
  { id: 'form', label: 'Details' },
  { id: 'review', label: 'Review' },
  { id: 'sign', label: 'Sign' },
];

/** What POST /api/v1/send/recipient answers. */
interface Resolved {
  target: { kind: 'handle'; handle: string; displayName: string } | { kind: 'address' };
  recipient: RecipientView;
}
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
 * /send/handle and /send/address (Individual): details → review → sign → done. It is the Business send flow with a different
 * front door: the first Continue turns a @handle or address into a saved Recipient, and from there every call is the existing
 * payout path (quote, create, sign with the same SignStep, report, status). Nothing is created until the person confirms the
 * review.
 */
export function SendMoney({
  mode,
  config,
  linkedWallets,
}: {
  mode: SendMode;
  config: SendConfig;
  /** The addresses of the person's verified wallets: the only ones that may sign, and never a valid destination. */
  linkedWallets: string[];
}) {
  const [step, setStep] = useState<Step>('form');
  const [to, setTo] = useState('');
  const [resolved, setResolved] = useState<Resolved | null>(null);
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
    setStep('form');
    setTo('');
    setResolved(null);
    setAmountText('');
    setAmountUnits(null);
    setNote('');
    setQuote(null);
    setCreated(null);
    setSent(null);
    setError(null);
  }

  /** Continue on the form: check and save the recipient on the server, then ask for the quote. */
  async function toReview() {
    const typed = to.trim();
    if (mode === 'address' && !/^0x/i.test(typed)) {
      setError('Enter a wallet address that starts with 0x.');
      return;
    }
    if (mode === 'handle' && /^0x/i.test(typed)) {
      setError('That looks like a wallet address. Use "Wallet address" to send to it.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const target = await api.post<Resolved>('/api/v1/send/recipient', { to: typed });
      setResolved(target);
      setQuote(
        await api.post<Quote>('/api/v1/payments/quote', {
          recipientId: target.recipient.id,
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
    <div className="space-y-6">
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

      {error ? <Alert>{error}</Alert> : null}

      {step === 'form' ? (
        <SendForm
          mode={mode}
          tokenAddress={config.tokenAddress}
          tokenSymbol={config.tokenSymbol}
          feeBps={config.payoutFeeBps}
          to={to}
          amountText={amountText}
          amountUnits={amountUnits}
          note={note}
          busy={busy}
          onTo={(value) => {
            setTo(value);
            setError(null);
          }}
          onAmount={(text, units) => {
            setAmountText(text);
            setAmountUnits(units);
          }}
          onNote={setNote}
          onContinue={() => void toReview()}
        />
      ) : null}

      {step === 'review' && recipient && quote ? (
        <div className="space-y-5">
          <h2 className="text-h2 font-semibold text-text">Review</h2>
          <div className="border-y border-border py-4 text-body">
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
              onClick={() => setStep('form')}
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
            <>
              <Alert>
                A check failed, so nothing will be signed. Cancel this payment and start again.
              </Alert>
              <Button
                full={false}
                variant="secondary"
                busy={busy}
                onClick={() => void cancelCreated()}
              >
                Cancel payment
              </Button>
            </>
          )}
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
    </div>
  );
}
