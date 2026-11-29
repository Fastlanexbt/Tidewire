import { LOCAL_WALLET_RDNS } from './announce';

/**
 * Which wallet screen is open (create, import, back up), kept OUTSIDE any menu so a menu that closes cannot take the screen with
 * it. The host component (components/wallet/local/local-wallet-host.tsx) draws them. A page that wants to carry on by itself once
 * the wallet exists (the connect button on the onboarding step, which also links the wallet to the account) registers with
 * `onWalletReady`; otherwise the host simply connects the new wallet.
 */

export type WalletDialogKind = 'create' | 'import' | 'backup';

let current: WalletDialogKind | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export const currentWalletDialog = (): WalletDialogKind | null => current;
export function subscribeWalletDialog(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function openWalletDialog(kind: WalletDialogKind): void {
  current = kind;
  notify();
}
export function closeWalletDialog(): void {
  current = null;
  notify();
}

type ReadyHandler = (connectorId: string) => boolean;
const ready = new Set<ReadyHandler>();

/** Register to be told when a wallet was just created or imported; return true from the handler when you take it from there. */
export function onWalletReady(handler: ReadyHandler): () => void {
  ready.add(handler);
  return () => ready.delete(handler);
}

/** Tells the registered pages; true when one of them took over (the host then does nothing). */
export function announceWalletReady(): boolean {
  for (const handler of ready) if (handler(LOCAL_WALLET_RDNS)) return true;
  return false;
}
