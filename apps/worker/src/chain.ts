// The read-only chain adapters moved to @tidewire/chain so the serverless sync in the web app uses the same ones.
// The worker holds no key and sends no transaction.
export {
  createChainPort,
  createIndexerChain,
  createSyncClient as createClient,
} from '@tidewire/chain';
export type { SyncChainClient as ChainClient } from '@tidewire/chain';
