import { isEncryptedBlob } from './crypto';
import type { EncryptedBlob } from './crypto';

/**
 * What this browser keeps of the wallet it created: the ENCRYPTED phrase and the public address, in localStorage. Never the phrase,
 * never the passcode, never a key. If the person clears this browser's data without a backup, the wallet is gone: the screens
 * that create it say so plainly.
 */

export const STORAGE_KEY = 'tw-local-wallet-v1';

export interface StoredWallet {
  address: `0x${string}`;
  blob: EncryptedBlob;
  createdAt: string;
}

/** The few things of `Storage` this needs, so a test can pass a plain object. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function browserStorage(): KeyValueStore | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null; // blocked storage (some private modes)
  }
}

export function readStoredWallet(
  storage: KeyValueStore | null = browserStorage(),
): StoredWallet | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const v = value as Record<string, unknown>;
    if (typeof v.address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(v.address)) return null;
    if (!isEncryptedBlob(v.blob)) return null;
    return {
      address: v.address as `0x${string}`,
      blob: v.blob,
      createdAt: typeof v.createdAt === 'string' ? v.createdAt : '',
    };
  } catch {
    return null;
  }
}

/** Returns false when the browser would not store it (the caller must say so: the wallet would not survive a reload). */
export function saveStoredWallet(
  wallet: StoredWallet,
  storage: KeyValueStore | null = browserStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(wallet));
    return readStoredWallet(storage) !== null;
  } catch {
    return false;
  }
}

export function clearStoredWallet(storage: KeyValueStore | null = browserStorage()): void {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // nothing to do
  }
}
