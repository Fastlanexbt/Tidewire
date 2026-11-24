import { defineChain, getAddress } from 'viem';
import type { Chain } from 'viem';

export const LOCAL_CHAIN_ID = 31337;
export const QIE_MAINNET_CHAIN_ID = 1990;
export const QIE_MAINNET_EXPLORER = 'https://mainnet.qie.digital';

/**
 * Canonical QUSDC on QIE Mainnet: verified source, 6 decimals, no proxy/pause/blacklist.
 * Confirmed on the explorer and by the live probe of 24 Nov 2026 (docs/feasibility/).
 * Other mainnet tokens also call themselves "QUSDC": always identify the token by address.
 */
export const CANONICAL_QUSDC = getAddress('0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5');

/** viem does not ship QIE in its chain list, so scripts pass this explicitly. */
export const QIE_MAINNET: Chain = defineChain({
  id: QIE_MAINNET_CHAIN_ID,
  name: 'QIE Mainnet',
  nativeCurrency: { name: 'QIE', symbol: 'QIE', decimals: 18 },
  // Measured order from the 24 Nov 2026 probe: rpc5 is the fastest.
  rpcUrls: {
    default: {
      http: [5, 1, 2, 3, 4].map((n) => `https://rpc${n}mainnet.qie.digital/`),
    },
  },
  blockExplorers: { default: { name: 'QIE Explorer', url: QIE_MAINNET_EXPLORER } },
});

/** The chain override hardhat-viem needs for QIE; undefined for the local Hardhat chain. */
export function chainOverride(chainId: number): Chain | undefined {
  return chainId === QIE_MAINNET_CHAIN_ID ? QIE_MAINNET : undefined;
}

export function explorerAddressUrl(chainId: number, address: string): string | null {
  return chainId === QIE_MAINNET_CHAIN_ID ? `${QIE_MAINNET_EXPLORER}/address/${address}` : null;
}

export function explorerTxUrl(chainId: number, hash: string): string | null {
  return chainId === QIE_MAINNET_CHAIN_ID ? `${QIE_MAINNET_EXPLORER}/tx/${hash}` : null;
}
