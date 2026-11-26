'use client';

import { useState } from 'react';
import { useAccount, useConnect, useConnectors, useDisconnect, useSignMessage } from 'wagmi';
import { connectState, walletErrorMessage } from '@/lib/wallet/button-state';
import { appChainId, appChainParams } from '@/lib/wallet/app-chain';
import { parseChainId, switchToChain } from '@/lib/wallet/switch-chain';
import type { Eip1193Provider } from '@/lib/wallet/switch-chain';
import { errorMessage } from '@/lib/api-client';
import { WalletConnectView } from './wallet-connect-view';
import type { ConnectViewState } from './wallet-connect-view';

/**
 * Connect a wallet, make sure it is on the app's chain (switching, or adding the chain on error 4902), then run
 * an action that needs a signature. Used for "Continue with QIE Wallet" and for linking your own wallet.
 * All the decisions live in lib/wallet/*; the look lives in WalletConnectView; this wires wagmi to both.
 */

export interface WalletAction {
  /** For example "Continue with QIE Wallet"; the wallet name replaces "QIE Wallet" for other wallets. */
  label: (walletName: string) => string;
  /** Runs once the wallet is connected on the right network. `sign` asks the wallet to sign a message. */
  run(args: { address: string; sign: (message: string) => Promise<string> }): Promise<void>;
}

type Phase = 'idle' | 'switching' | 'signing';

export function WalletConnectButton({ action }: { action: WalletAction }) {
  const wallets = useConnectors();
  const { connectAsync, status } = useConnect();
  const { address, chainId, status: accountStatus } = useAccount();
  const { disconnect } = useDisconnect();
  const { signMessageAsync } = useSignMessage();
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | undefined>();
  const [connectingWallet, setConnectingWallet] = useState<string | undefined>();

  const options = wallets.map((w) => ({ id: w.id, name: w.name }));
  const state = connectState({
    wallets: options,
    status: status === 'pending' ? 'connecting' : accountStatus,
    connectingWallet,
    address,
    chainId,
    expectedChainId: appChainId(),
    switching: phase === 'switching',
    error,
  });
  const view: ConnectViewState = phase === 'signing' ? { kind: 'signing' } : state;

  async function go(connectorId: string) {
    const connector = wallets.find((w) => w.id === connectorId);
    if (!connector) return;
    setError(undefined);
    setConnectingWallet(connector.name);
    try {
      const connected = await connectAsync({ connector });
      const account = connected.accounts[0];
      if (!account) throw new Error('no account');

      if (connected.chainId !== appChainId()) {
        setPhase('switching');
        const provider = (await connector.getProvider()) as Eip1193Provider;
        const switched = await switchToChain(provider, appChainParams());
        if (!switched.ok) {
          setError(switched.message);
          return;
        }
        const now = parseChainId(await provider.request({ method: 'eth_chainId' }));
        if (now !== appChainId()) {
          setError('Your wallet is still on another network. Switch it and try again.');
          return;
        }
      }

      setPhase('signing');
      await action.run({
        address: account,
        sign: (message) => signMessageAsync({ message, account, connector }),
      });
    } catch (e) {
      // The wallet's own words (a rejection) get calm copy; our API's problems keep their message.
      const wallet = walletErrorMessage(e);
      setError(wallet.startsWith('Something went wrong') ? errorMessage(e) : wallet);
    } finally {
      setPhase('idle');
      setConnectingWallet(undefined);
    }
  }

  return (
    <WalletConnectView
      state={view}
      fallbackWallets={options}
      label={action.label}
      onPick={(id) => void go(id)}
      onDisconnect={() => disconnect()}
    />
  );
}
