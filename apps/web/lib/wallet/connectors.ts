/**
 * Wallet discovery and ordering (BLOCKCHAIN_ARCHITECTURE.md §7, QIE_ECOSYSTEM.md §2). Wallets announce
 * themselves through EIP-6963; QIE Wallet's reverse-DNS id is `me.qiewallet`. It is always listed FIRST.
 */

export const QIE_WALLET_RDNS = 'me.qiewallet';
export const METAMASK_RDNS = 'io.metamask';
export const QIE_WALLET_URL = 'https://qiewallet.me';

export interface WalletOption {
  /** Connector id; for an EIP-6963 wallet this is its rdns. */
  id: string;
  name: string;
}

export const isQieWallet = (w: Pick<WalletOption, 'id'>): boolean => w.id === QIE_WALLET_RDNS;

/** QIE Wallet first, MetaMask second, everything else alphabetically. Never mutates the input. */
export function rankWallets<T extends WalletOption>(wallets: readonly T[]): T[] {
  const rank = (w: T): number => (isQieWallet(w) ? 0 : w.id === METAMASK_RDNS ? 1 : 2);
  return [...wallets].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/**
 * Drops the generic "Injected" connector when a named EIP-6963 wallet is present (it would be the same
 * wallet listed twice), and keeps it as the fallback when none announced itself.
 */
export function dedupeWallets<T extends WalletOption>(wallets: readonly T[]): T[] {
  const named = wallets.filter((w) => w.id !== 'injected');
  return named.length > 0 ? named : [...wallets];
}
