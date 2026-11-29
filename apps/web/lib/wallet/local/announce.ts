import { createLocalProvider } from './provider';
import type { LocalProvider } from './provider';
import { readStoredWallet } from './store';
import { lockWallet, subscribeSession, unlockedAccount, unlockWithPasscode } from './session';
import { requestConfirm, requestUnlock } from './ui-bridge';
import { appChain } from '@/lib/wallet/app-chain';

/**
 * Puts the wallet a person created in this browser next to QIE Wallet and MetaMask in every "connect a wallet" list: it
 * announces itself through EIP-6963 (the standard wagmi already listens to) once a wallet has been saved here. There is ONE provider
 * object for the page; creating, importing, locking and unlocking change what it answers, not which object it is.
 */

export const LOCAL_WALLET_RDNS = 'tidewire.wallet';
export const LOCAL_WALLET_NAME = 'Tidewire Wallet';
export const LOCAL_WALLET_UUID = '3b5a2d0e-6f1c-4c7e-9d58-2a4f6e8b1c93';

const ICON =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#14502e"/><path d="M8 12h16v10H8zM8 12l3-4h10l3 4" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>',
  );

let provider: LocalProvider | null = null;
let unsubscribe: (() => void) | null = null;

async function rpc(method: string, params: unknown[]): Promise<unknown> {
  const url = appChain().rpcUrls.default.http[0];
  if (!url) throw new Error('No QIE network address is configured.');
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const json = (await response.json()) as { result?: unknown; error?: { message?: string } };
  if (json.error) throw new Error(json.error.message ?? 'The QIE network refused the request.');
  return json.result;
}

/** The single provider of this page (created on first use). */
export function localWalletProvider(): LocalProvider {
  if (provider) return provider;
  const created = createLocalProvider({
    chain: appChain(),
    rpc,
    getAccount: unlockedAccount,
    async ensureUnlocked() {
      const stored = readStoredWallet();
      if (!stored) throw new Error('No wallet is saved in this browser.');
      if (!unlockedAccount()) await requestUnlock(); // the prompt calls unlockWithPasscode itself
      const account = unlockedAccount();
      if (!account) throw new Error('The wallet is locked.');
      return account;
    },
    confirm: (details) => requestConfirm(details),
  });
  // Locking or unlocking tells the app (an empty list disconnects it).
  unsubscribe?.();
  unsubscribe = subscribeSession(() => {
    const account = unlockedAccount();
    created.emit('accountsChanged', account ? [account.address] : []);
  });
  provider = created;
  return created;
}

type Win = Pick<Window, 'addEventListener' | 'removeEventListener' | 'dispatchEvent'>;

function announce(win: Win): void {
  const detail = Object.freeze({
    info: Object.freeze({
      uuid: LOCAL_WALLET_UUID,
      name: LOCAL_WALLET_NAME,
      icon: ICON,
      rdns: LOCAL_WALLET_RDNS,
    }),
    provider: localWalletProvider(),
  });
  win.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
}

/**
 * Starts announcing: now, and whenever a page asks (EIP-6963's `requestProvider`), but only while a wallet is saved in this
 * browser. Returns a function that stops. Call `announceNow()` right after creating or importing a wallet.
 */
export function startLocalWalletAnnouncer(win: Win): { stop: () => void; announceNow: () => void } {
  const onRequest = () => {
    if (readStoredWallet()) announce(win);
  };
  win.addEventListener('eip6963:requestProvider', onRequest);
  onRequest();
  return {
    stop: () => win.removeEventListener('eip6963:requestProvider', onRequest),
    announceNow: onRequest,
  };
}

/** Announces right now (after a wallet was created or imported), when a wallet is saved in this browser. */
export function announceLocalWalletNow(): void {
  if (typeof window !== 'undefined' && readStoredWallet()) announce(window);
}

/** For the passcode prompt: opens the saved wallet (throws `WrongPasscodeError` when the passcode is wrong). */
export async function unlockSavedWallet(passcode: string): Promise<void> {
  const stored = readStoredWallet();
  if (!stored) throw new Error('No wallet is saved in this browser.');
  await unlockWithPasscode(stored, passcode);
}

export { lockWallet };
