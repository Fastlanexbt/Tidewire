'use client';

import { Alert, Button } from '@/components/ui/primitives';
import type { WalletConnection } from '@/lib/wallet/use-wallet-connection';

/**
 * A wallet is connected, but on another network than QIE Mainnet: the one notice and the one button ("Switch to QIE Mainnet", which
 * adds the network when the wallet does not know it). Used by every screen that signs (Send, payouts, batches, the checkout), so
 * none of them ever asks a connected person to "Connect a wallet".
 */
export function WrongNetworkNotice({
  net,
  what = 'Payments',
}: {
  net: Pick<WalletConnection, 'networkName' | 'error' | 'switching' | 'switchNetwork'>;
  /** The subject of "… are made on QIE Mainnet", for example "Payments" or "Swaps". */
  what?: string;
}) {
  return (
    <div className="space-y-3">
      <Alert tone="warning">
        Your wallet is on a different network. {what} are made on {net.networkName}. Switch networks
        to continue; nothing has been sent.
      </Alert>
      {net.error ? <Alert>{net.error}</Alert> : null}
      <Button full={false} busy={net.switching} onClick={() => void net.switchNetwork()}>
        Switch to {net.networkName}
      </Button>
    </div>
  );
}
