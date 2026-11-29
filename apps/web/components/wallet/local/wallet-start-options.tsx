'use client';

import { openWalletDialog } from '@/lib/wallet/local/dialogs';
import { Button } from '@/components/ui/primitives';
import { useLocalWallet } from './local-wallet-host';

/**
 * The second choice next to "Connect existing wallet": "Create a wallet for me", and "Import with recovery phrase" for someone who
 * already has the 12 words from another device. Shown where a person without a wallet needs one. Once a wallet exists in this
 * browser it is listed with the others ("Tidewire Wallet") and this offer goes away.
 */
export function WalletStartOptions() {
  const { stored } = useLocalWallet();
  if (stored) return null;
  return (
    <div className="space-y-2 border-t border-border pt-4">
      <p className="text-center text-caption text-text-muted">No wallet yet?</p>
      <Button size="lg" variant="secondary" onClick={() => openWalletDialog('create')}>
        Create a wallet for me
      </Button>
      <button
        type="button"
        onClick={() => openWalletDialog('import')}
        className="inline-flex min-h-11 w-full items-center justify-center text-body font-medium text-brand-600 underline underline-offset-4"
      >
        Import with recovery phrase
      </button>
      <p className="text-center text-caption text-text-muted">
        Non-custodial: the wallet is created on this device and Tidewire never sees your keys.
      </p>
    </div>
  );
}
