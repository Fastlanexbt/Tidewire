import { isSupportedChainId } from '@tidewire/config/chains';
import { chains } from '@tidewire/chain';
import type { ChainParams } from './switch-chain';

/**
 * The chain this deployment runs on, from NEXT_PUBLIC_CHAIN_ID (31337 locally, 1990 in production). It is
 * referenced as a literal so Next inlines it into the browser bundle. An unsupported value is a build mistake
 * and fails loudly instead of silently defaulting.
 */
export function appChainId(): 1990 | 31337 {
  const value = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 31337);
  if (!isSupportedChainId(value)) {
    throw new Error('NEXT_PUBLIC_CHAIN_ID must be 31337 (local) or 1990 (QIE Mainnet)');
  }
  return value;
}

/** The viem chain object of the app chain (QIE Mainnet in production, the local node in development). */
export function appChain() {
  return chains[appChainId()];
}

/** The wallet-facing description of the app chain, for `wallet_addEthereumChain`. */
export function appChainParams(): ChainParams {
  const chain = chains[appChainId()];
  return {
    id: chain.id,
    name: chain.name,
    nativeCurrency: chain.nativeCurrency,
    rpcUrls: chain.rpcUrls.default.http,
    explorerUrl: chain.blockExplorers?.default.url,
  };
}
