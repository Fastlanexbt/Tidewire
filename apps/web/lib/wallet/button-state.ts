import { dedupeWallets, rankWallets } from './connectors';
import type { WalletOption } from './connectors';

/**
 * Every visible state of the connect button as one pure decision, so the component only renders it and the
 * logic is unit-tested (CLAUDE.md rule 16: no business rules in components).
 */

export type ConnectState =
  /** No wallet extension announced itself: offer to install QIE Wallet. */
  | { kind: 'no-wallet' }
  /** Wallets are available; nothing connected yet. `wallets` is ranked, QIE Wallet first. */
  | { kind: 'idle'; wallets: WalletOption[] }
  | { kind: 'connecting'; walletName: string }
  | { kind: 'wrong-network'; address: string; expectedChainId: number }
  | { kind: 'switching'; address: string }
  | { kind: 'connected'; address: string }
  | { kind: 'error'; message: string; wallets: WalletOption[] };

export interface ConnectInputs {
  wallets: readonly WalletOption[];
  status: 'disconnected' | 'connecting' | 'reconnecting' | 'connected';
  connectingWallet?: string;
  address?: string;
  chainId?: number;
  expectedChainId: number;
  switching: boolean;
  error?: string;
}

export function connectState(i: ConnectInputs): ConnectState {
  if (i.status === 'connecting' || i.status === 'reconnecting') {
    return { kind: 'connecting', walletName: i.connectingWallet ?? 'your wallet' };
  }
  if (i.status === 'connected' && i.address) {
    if (i.switching) return { kind: 'switching', address: i.address };
    if (i.chainId !== i.expectedChainId) {
      return { kind: 'wrong-network', address: i.address, expectedChainId: i.expectedChainId };
    }
    return { kind: 'connected', address: i.address };
  }
  const wallets = rankWallets(dedupeWallets(i.wallets));
  if (i.error) return { kind: 'error', message: i.error, wallets };
  if (wallets.length === 0) return { kind: 'no-wallet' };
  return { kind: 'idle', wallets };
}

/** User-facing words for a wallet failure. A rejection (4001) is calm and is not an error. */
export function walletErrorMessage(error: unknown): string {
  const e = (typeof error === 'object' && error !== null ? error : {}) as {
    code?: unknown;
    name?: string;
    message?: string;
    cause?: { code?: unknown };
  };
  const code = e.code ?? e.cause?.code;
  if (code === 4001 || /user rejected|user denied|rejected the request/i.test(e.message ?? '')) {
    return 'You cancelled the request in your wallet. Nothing was sent.';
  }
  if (code === -32002)
    return 'Your wallet already has a request open. Open it and approve or reject it.';
  return 'Something went wrong with your wallet. Try again.';
}
