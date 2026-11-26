import {
  LOCAL_CHAIN_ID,
  QIE_MAINNET_CHAIN_ID,
  defaultRpcUrls,
  isSupportedChainId,
} from '@tidewire/config/chains';
import type { ChainId } from '@tidewire/config/chains';
import { defineChain } from 'viem';
import type { Chain } from 'viem';

/**
 * QIE Mainnet (chain 1990). RPC order is the measured one (rpc5 fastest, then rpc1..rpc4;
 * docs/feasibility/rpc-probe-report.md). There is no testnet.
 */
export const qieMainnet = defineChain({
  id: QIE_MAINNET_CHAIN_ID,
  name: 'QIE Mainnet',
  nativeCurrency: { name: 'QIE', symbol: 'QIE', decimals: 18 },
  rpcUrls: { default: { http: defaultRpcUrls(QIE_MAINNET_CHAIN_ID) } },
  blockExplorers: { default: { name: 'QIE Explorer', url: 'https://mainnet.qie.digital' } },
});

/** The local Hardhat chain (31337) used for development and tests. */
export const hardhatLocal = defineChain({
  id: LOCAL_CHAIN_ID,
  name: 'Hardhat (local)',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: defaultRpcUrls(LOCAL_CHAIN_ID) } },
});

export const chains: Record<ChainId, Chain> = {
  [QIE_MAINNET_CHAIN_ID]: qieMainnet,
  [LOCAL_CHAIN_ID]: hardhatLocal,
};

/** Returns the chain definition, or throws for any chain Tidewire does not run on (including testnets). */
export function chainFor(chainId: number): Chain {
  if (!isSupportedChainId(chainId)) {
    throw new Error(
      `Unsupported chain ${chainId}. Tidewire runs on QIE Mainnet (1990) and the local chain (31337) only.`,
    );
  }
  return chains[chainId];
}
