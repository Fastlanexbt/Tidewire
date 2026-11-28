// The indexer moved to @tidewire/core/sync so the serverless sync in the web app runs the SAME code as this worker.
export { Indexer } from '@tidewire/core/sync';
export type { IndexerChain, IndexerConfig, IndexerDeps, TickResult } from '@tidewire/core/sync';
