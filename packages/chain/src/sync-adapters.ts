import type { ChainId } from '@tidewire/config/chains';
import { tidewireRouterAbi } from './abi';
import { publicClient } from './clients';

/**
 * The read-only view of the chain the payment sync needs (the indexer and the reconciler), built on `publicClient`: every RPC
 * in the given order (rpc5, rpc1, rpc2, rpc3, rpc4 on mainnet) is tried once with an 8 s timeout, and an endpoint that failed
 * is tried last for the next minute (see clients.ts). Used by the always-on worker (local development) and by the serverless
 * sync (production).
 * It holds no key and sends no transaction. The shapes returned are structural: `@tidewire/core` declares the matching
 * interfaces (`IndexerChain`, `ChainPort`), and this package does not import it.
 */

export function createSyncClient(env: { CHAIN_ID: number; QIE_RPC_URLS: string[] }) {
  return publicClient(env.CHAIN_ID as ChainId, { rpcUrls: env.QIE_RPC_URLS });
}
export type SyncChainClient = ReturnType<typeof createSyncClient>;

export interface RawLog {
  eventName: string;
  args: Record<string, unknown>;
  transactionHash: string | null;
  logIndex: number | null;
  blockNumber: bigint | null;
  removed?: boolean;
}

export function createIndexerChain(client: SyncChainClient) {
  return {
    getBlockNumber: (): Promise<bigint> => client.getBlockNumber(),
    async getRouterLogs(address: string, from: bigint, to: bigint): Promise<RawLog[]> {
      const logs = await client.getContractEvents({
        address: address as `0x${string}`,
        abi: tidewireRouterAbi,
        fromBlock: from,
        toBlock: to,
      });
      return logs.map((l) => ({
        eventName: l.eventName,
        args: l.args as unknown as Record<string, unknown>,
        transactionHash: l.transactionHash,
        logIndex: l.logIndex,
        blockNumber: l.blockNumber,
        removed: l.removed,
      }));
    },
    async getBlockTime(blockNumber: bigint): Promise<Date> {
      const block = await client.getBlock({ blockNumber });
      return new Date(Number(block.timestamp) * 1000);
    },
  };
}

/** What the reconciler needs from the chain: the head, and a receipt (null when the transaction is unknown). */
export function createChainPort(client: SyncChainClient) {
  return {
    getBlockNumber: (): Promise<bigint> => client.getBlockNumber(),
    async getTransactionReceipt(
      hash: string,
    ): Promise<{ status: 'success' | 'reverted'; blockNumber: bigint } | null> {
      try {
        const receipt = await client.getTransactionReceipt({ hash: hash as `0x${string}` });
        return { status: receipt.status, blockNumber: receipt.blockNumber };
      } catch (error) {
        if (error instanceof Error && error.name === 'TransactionReceiptNotFoundError') return null;
        throw error;
      }
    },
  };
}
