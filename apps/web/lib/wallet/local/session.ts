import { mnemonicToAccount } from 'viem/accounts';
import type { LocalAccount } from 'viem';
import { decryptPhrase } from './crypto';
import { normalizePhrase } from './phrase';
import type { StoredWallet } from './store';

/**
 * The unlocked wallet for THIS page session. The decrypted phrase is turned into a signing account and kept only in this variable
 * (memory): not in storage, not in a cookie, not in React state. Closing or reloading the page forgets it; "Lock wallet" forgets it
 * at once. Unlocking needs the passcode.
 */

let account: LocalAccount | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

export function unlockedAccount(): LocalAccount | null {
  return account;
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Opens the stored wallet with the passcode (throws `WrongPasscodeError` when it is not right). */
export async function unlockWithPasscode(
  stored: StoredWallet,
  passcode: string,
): Promise<LocalAccount> {
  const phrase = await decryptPhrase(stored.blob, passcode);
  account = mnemonicToAccount(normalizePhrase(phrase));
  notify();
  return account;
}

/** A wallet that was just created or imported is open already (the person has just typed the passcode). */
export function unlockWithPhrase(phrase: string): LocalAccount {
  account = mnemonicToAccount(normalizePhrase(phrase));
  notify();
  return account;
}

export function lockWallet(): void {
  if (account === null) return;
  account = null;
  notify();
}
