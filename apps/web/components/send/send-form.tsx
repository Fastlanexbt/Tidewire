'use client';

import { formatAmount, maxSendableUnits, mulBps } from '@tidewire/core/money';
import { useAccount } from 'wagmi';
import { InfoRow, RowList } from '@/components/app/list-rows';
import { usePayerBalances } from '@/components/checkout/use-balances';
import { MoneyInput } from '@/components/ui/money-input';
import { Button, TextField } from '@/components/ui/primitives';
import { WalletConnectButton } from '@/components/wallet/wallet-connect-button';
import { useWalletNetwork } from '@/lib/wallet/use-wallet-network';
import { MODE_TEXT } from './send-modes';
import type { SendMode } from './send-modes';

/**
 * The Send form, as rows: Asset, Network (read-only), Available balance, then the recipient, the amount with Max, an optional
 * note and a full-width Continue. The amount plus the fee must fit the balance; when it does not, the field says so in words
 * before anything is created. The balance is the connected wallet's, read from the chain.
 */
export function SendForm({
  mode,
  tokenAddress,
  tokenSymbol,
  feeBps,
  to,
  amountText,
  amountUnits,
  note,
  busy,
  onTo,
  onAmount,
  onNote,
  onContinue,
}: {
  mode: SendMode;
  tokenAddress: string;
  tokenSymbol: string;
  feeBps: number;
  to: string;
  amountText: string;
  amountUnits: bigint | null;
  note: string;
  busy: boolean;
  onTo: (value: string) => void;
  onAmount: (text: string, units: bigint | null) => void;
  onNote: (note: string) => void;
  onContinue: () => void;
}) {
  const { address, status } = useAccount();
  const net = useWalletNetwork();
  const { balances } = usePayerBalances(address, tokenAddress);
  const balance = balances?.qusdc ?? null;
  const needed = amountUnits === null ? null : amountUnits + mulBps(amountUnits, feeBps);
  const tooMuch = balance !== null && needed !== null && needed > balance;
  const max = balance === null ? null : maxSendableUnits(balance, feeBps);
  const text = MODE_TEXT[mode];

  return (
    <form
      className="space-y-6"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!tooMuch) onContinue();
      }}
    >
      <RowList label="Payment details">
        <InfoRow label="Asset">{tokenSymbol}</InfoRow>
        <InfoRow label="Network">{net.networkName}</InfoRow>
        <InfoRow label="Available balance">
          {status !== 'connected' ? (
            <span className="text-text-muted">Connect a wallet</span>
          ) : balance === null ? (
            'Unavailable'
          ) : (
            <span aria-live="polite" className="t-amount">
              {formatAmount(balance)} {tokenSymbol}
            </span>
          )}
        </InfoRow>
      </RowList>
      {status !== 'connected' ? (
        <WalletConnectButton
          allowCreate
          action={{ label: (name) => `Connect ${name}`, run: async () => undefined }}
        />
      ) : null}

      <TextField
        label={text.label}
        placeholder={text.placeholder}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        required
        value={to}
        onChange={(e) => onTo(e.target.value)}
        hint={text.hint}
      />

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
        {max !== null && max > 0n ? (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onAmount(formatAmount(max), max)}
              className="inline-flex min-h-11 items-center rounded-full border border-border-strong px-5 font-medium text-text hover:bg-surface-2"
            >
              Max
            </button>
          </div>
        ) : null}
      </div>

      <TextField
        label="Note (optional)"
        maxLength={200}
        value={note}
        onChange={(e) => onNote(e.target.value)}
        hint={`Only you see this, in your history. ${200 - note.length} characters left.`}
      />

      <Button
        type="submit"
        size="lg"
        busy={busy}
        disabled={to.trim() === '' || amountUnits === null || tooMuch}
      >
        {busy ? 'Checking…' : 'Continue'}
      </Button>
    </form>
  );
}
