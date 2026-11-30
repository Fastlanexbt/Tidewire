'use client';

import { useEffect, useRef, useState } from 'react';
import { useConnect, useSignMessage } from 'wagmi';
import { connectState, walletErrorMessage } from '@/lib/wallet/button-state';
import { appChainId } from '@/lib/wallet/app-chain';
import { requestSwitchToApp } from '@/lib/wallet/network-switch';
import { parseChainId } from '@/lib/wallet/switch-chain';
import type { Eip1193Provider } from '@/lib/wallet/switch-chain';
import { useWalletConnection } from '@/lib/wallet/use-wallet-connection';
import { errorMessage } from '@/lib/api-client';
import { onWalletReady } from '@/lib/wallet/local/dialogs';
import { WalletStartOptions } from './local/wallet-start-options';
import { useWalletConnectors } from '@/lib/wallet/use-wallet-connectors';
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

export function WalletConnectButton({
  action,
  allowCreate = false,
}: {
  action: WalletAction;
  /**
   * Also offer "Create a wallet for me" and "Import with recovery phrase" (non-custodial, in this browser) for a person who has no
   * wallet. Off on the sign-in page and the public checkout, where the person is expected to bring a wallet.
   */
  allowCreate?: boolean;
}) {
  const wallets = useWalletConnectors();
  const { connectAsync, status } = useConnect();
  // The one wallet connection every screen reads. `status` is wagmi's own (this view's "connecting" state needs it, and the
  // server draws the wallet list, not a spinner).
  const { address, chainId, disconnect, status: accountStatus } = useWalletConnection();
  const { signMessageAsync } = useSignMessage();
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | undefined>();
  const [connectingWallet, setConnectingWallet] = useState<string | undefined>();
  // A wallet was just created or imported on this page: carry on with it (connect, then the same action) once it is listed.
  const autoId = useRef<string | null>(null);
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    if (!allowCreate) return;
    return onWalletReady((id) => {
      autoId.current = id;
      setWaiting((n) => n + 1); // a render, so the effect below looks again once the wallet is listed
      return true;
    });
  }, [allowCreate]);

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
        // The same shared request the automatic switch uses (one prompt, never two; a wallet already switched is not asked).
        const switched = await requestSwitchToApp(async () => provider);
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

  useEffect(() => {
    const id = autoId.current;
    if (id === null || !wallets.some((w) => w.id === id)) return;
    autoId.current = null;
    void go(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once when the new wallet shows up in the list
  }, [wallets, waiting]);

  return (
    <WalletConnectView
      state={view}
      fallbackWallets={options}
      label={action.label}
      onPick={(id) => void go(id)}
      onDisconnect={() => disconnect()}
      startOptions={allowCreate ? <WalletStartOptions /> : undefined}
    />
  );
}
