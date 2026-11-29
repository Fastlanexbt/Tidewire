import { announceLocalWalletNow } from './announce';
import { decryptPhrase, encryptPhrase } from './crypto';
import { addressOfPhrase, normalizePhrase } from './phrase';
import { unlockWithPhrase } from './session';
import { readStoredWallet, saveStoredWallet } from './store';
import { refreshLocalWalletState } from './state';

/** What the create / import / backup screens do. Browser only; nothing here talks to a server. */

/**
 * Encrypts the phrase with the passcode, keeps ONLY the encrypted blob and the public address in this browser, opens the wallet for
 * this page session and lets the connect lists see it. Throws when the browser would not store it (the wallet would not survive
 * a reload, so the person must be told instead of being shown a wallet that will vanish).
 */
export async function saveNewWallet(phrase: string, passcode: string): Promise<`0x${string}`> {
  const clean = normalizePhrase(phrase);
  const address = addressOfPhrase(clean);
  const blob = await encryptPhrase(clean, passcode);
  const saved = saveStoredWallet({ address, blob, createdAt: new Date().toISOString() });
  if (!saved) {
    throw new Error(
      'This browser would not save the wallet (private browsing or blocked storage). Nothing was created.',
    );
  }
  unlockWithPhrase(clean);
  refreshLocalWalletState();
  announceLocalWalletNow();
  return address;
}

/** The recovery phrase, for "Back up recovery phrase": needs the passcode again (throws `WrongPasscodeError` when it is wrong). */
export async function revealRecoveryPhrase(passcode: string): Promise<string> {
  const stored = readStoredWallet();
  if (!stored) throw new Error('No wallet is saved in this browser.');
  return decryptPhrase(stored.blob, passcode);
}
