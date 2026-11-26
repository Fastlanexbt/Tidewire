import { chains } from '@tidewire/chain';
// `injected` comes from wagmi's main entry on purpose: `wagmi/connectors` would pull in WalletConnect, Safe,
// Coinbase and the rest (and their optional peer dependencies) for connectors Tidewire does not offer.
import { createConfig, http, injected } from 'wagmi';
import { appChainId } from './app-chain';

/**
 * wagmi for the browser (BLOCKCHAIN_ARCHITECTURE.md §7): the `injected` connector with EIP-6963 discovery, so
 * every installed wallet announces itself and QIE Wallet (rdns `me.qiewallet`) can be listed first. Only the app
 * chain is configured: there is no testnet and no other network to offer.
 */
export function createWagmiConfig() {
  const chain = chains[appChainId()];
  return createConfig({
    chains: [chain],
    connectors: [injected()],
    transports: { [chain.id]: http() },
    multiInjectedProviderDiscovery: true,
    ssr: true,
  });
}
