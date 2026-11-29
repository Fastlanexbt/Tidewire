'use client';

import { formatAmount, maxSendableUnits, mulBps } from '@tidewire/core/money';
import { useAccount } from 'wagmi';
import { usePayerBalances } from '@/components/checkout/use-balances';
import { MoneyInput } from '@/components/ui/money-input';
import { Button, TextField } from '@/components/ui/primitives';
import { WalletConnectButton } from '@/components/wallet/wallet-connect-button';
import { shortAddress } from '@/lib/format';

/**
 * Step 2 of Send: how much, with the wallet's balance, a Max button and an optional note (200 characters at most). The amount
 * plus the fee must fit the balance; when it does not, the field says so in words before anything is created.
 */
export function AmountStep({
  recipientName,
  recipientAddress,
  tokenAddress,
  tokenSymbol,
  feeBps,
  amountText,
  amountUnits,
  note,
  busy,
  onAmount,
  onNote,
  onBack,
  onContinue,
}: {
  recipientName: string;
  recipientAddress: string;
  tokenAddress: string;
  tokenSymbol: string;
  feeBps: number;
  amountText: string;
  amountUnits: bigint | null;
  note: string;
  busy: boolean;
  onAmount: (text: string, units: bigint | null) => void;
  onNote: (note: string) => void;
  onBack: () => void;
  onContinue: () => void;
}) {
  const { address, status } = useAccount();
  const { balances } = usePayerBalances(address, tokenAddress);
  const balance = balances?.qusdc ?? null;
  const needed = amountUnits === null ? null : amountUnits + mulBps(amountUnits, feeBps);
  const tooMuch = balance !== null && needed !== null && needed > balance;
  const max = balance === null ? null : maxSendableUnits(balance, feeBps);

  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!tooMuch) onContinue();
      }}
    >
      <h2 className="text-h2 font-semibold text-text">How much?</h2>
      <p className="break-words text-body text-text-muted">
        To <strong className="text-text">{recipientName}</strong>
        {' · '}
        <span className="font-mono text-caption">{shortAddress(recipientAddress)}</span>
      </p>

      <div className="space-y-2">
        <MoneyInput
          label={`Amount (${tokenSymbol})`}
          required
          value={amountText}
          onChange={onAmount}
          error={
            tooMuch
              ? `You have ${formatAmount(balance)} ${tokenSymbol}, but this needs ${formatAmount(needed)} (the amount plus the fee).`
              : null
          }
          hint="The recipient receives this amount. The fee, if any, is added on top."
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-text-muted">
          {status === 'connected' ? (
            <span aria-live="polite">
              Your balance:{' '}
              <strong className="t-amount text-text">
                {balance === null ? 'unavailable' : `${formatAmount(balance)} ${tokenSymbol}`}
              </strong>
            </span>
          ) : (
            <span>Connect your wallet to see your balance.</span>
          )}
          {max !== null && max > 0n ? (
            <button
              type="button"
              onClick={() => onAmount(formatAmount(max), max)}
              className="inline-flex min-h-11 items-center rounded-full border border-border-strong px-4 font-medium text-text hover:bg-surface-2"
            >
              Max
            </button>
          ) : null}
        </div>
        {status !== 'connected' ? (
          <WalletConnectButton
            action={{ label: (name) => `Connect ${name}`, run: async () => undefined }}
          />
        ) : null}
      </div>

      <TextField
        label="Note (optional)"
        maxLength={200}
        value={note}
        onChange={(e) => onNote(e.target.value)}
        hint={`Only you see this, in your history. ${200 - note.length} characters left.`}
      />

      <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-between">
        <Button
          type="button"
          full={false}
          variant="secondary"
          className="w-full sm:w-auto"
          onClick={onBack}
        >
          Back
        </Button>
        <Button
          type="submit"
          full={false}
          className="w-full sm:w-auto"
          busy={busy}
          disabled={amountUnits === null || tooMuch}
        >
          Review payment
        </Button>
      </div>
    </form>
  );
}
