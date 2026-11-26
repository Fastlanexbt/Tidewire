import { QIE_MAINNET_CHAIN_ID } from '@tidewire/config/chains';

const EXPLORERS: Record<number, string> = {
  [QIE_MAINNET_CHAIN_ID]: 'https://mainnet.qie.digital',
};

/** The explorer base URL, or null when the chain has none (the local chain). */
export function explorerBaseUrl(chainId: number): string | null {
  return EXPLORERS[chainId] ?? null;
}

/** "View on QIE Explorer" link for a transaction, or null when the chain has no explorer. */
export function txUrl(chainId: number, hash: string): string | null {
  const base = explorerBaseUrl(chainId);
  return base ? `${base}/tx/${hash}` : null;
}

/** Explorer link for an address (wallet or contract), or null when the chain has no explorer. */
export function addressUrl(chainId: number, address: string): string | null {
  const base = explorerBaseUrl(chainId);
  return base ? `${base}/address/${address}` : null;
}
