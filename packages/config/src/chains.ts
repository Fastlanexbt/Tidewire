/** Chains Tidewire runs on. There is no testnet: local Hardhat (31337) and QIE Mainnet (1990). */
export const LOCAL_CHAIN_ID = 31337;
export const QIE_MAINNET_CHAIN_ID = 1990;
export const SUPPORTED_CHAIN_IDS = [LOCAL_CHAIN_ID, QIE_MAINNET_CHAIN_ID] as const;
export type ChainId = (typeof SUPPORTED_CHAIN_IDS)[number];

export function isSupportedChainId(value: number): value is ChainId {
  return (SUPPORTED_CHAIN_IDS as readonly number[]).includes(value);
}

/**
 * Mainnet RPC order, from the measured probe of 24 Nov 2026 (docs/feasibility/rpc-probe-report.md):
 * rpc5 is the fastest, then rpc1..rpc4. The viem fallback transport uses this order.
 */
const MAINNET_RPC_ORDER = [5, 1, 2, 3, 4] as const;

export const LOCAL_RPC_URL = 'http://127.0.0.1:8545';

export function defaultRpcUrls(chainId: ChainId): string[] {
  if (chainId === QIE_MAINNET_CHAIN_ID) {
    return MAINNET_RPC_ORDER.map((n) => `https://rpc${n}mainnet.qie.digital/`);
  }
  return [LOCAL_RPC_URL];
}

/** QIE RPCs reject eth_getLogs spans over this many blocks (measured on all 5 mainnet RPCs). */
export const MAX_GETLOGS_RANGE = 10_000;
