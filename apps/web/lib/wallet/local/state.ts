import { subscribeSession, unlockedAccount } from './session';
import { readStoredWallet } from './store';
import type { StoredWallet } from './store';

/**
 * What the screens need to know about the wallet kept in this browser: is there one, which address, is it unlocked right now.
 * An external store (React reads it with useSyncExternalStore): the snapshot object only changes when something did.
 */

export interface LocalWalletState {
  stored: StoredWallet | null;
  unlocked: boolean;
}

export const NO_LOCAL_WALLET: LocalWalletState = { stored: null, unlocked: false };

const listeners = new Set<() => void>();
let snapshot: LocalWalletState = NO_LOCAL_WALLET;
let started = false;

function compute(): LocalWalletState {
  const stored = readStoredWallet();
  const unlocked = unlockedAccount() !== null;
  if (
    snapshot.stored?.address === stored?.address &&
    snapshot.stored?.createdAt === stored?.createdAt &&
    snapshot.unlocked === unlocked
  ) {
    return snapshot;
  }
  return { stored, unlocked };
}

/** Re-reads storage and the session; call after anything that saved or removed the wallet. */
export function refreshLocalWalletState(): void {
  const next = compute();
  if (next === snapshot) return;
  snapshot = next;
  listeners.forEach((listener) => listener());
}

export function getLocalWalletState(): LocalWalletState {
  if (!started && typeof window !== 'undefined') {
    started = true;
    snapshot = compute();
    subscribeSession(refreshLocalWalletState);
  }
  return snapshot;
}

export function subscribeLocalWalletState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
