import { publicClient, tidewireRouterAbi } from '@tidewire/chain';
import type { ChainPort } from '@tidewire/core';
import type { WorkerEnv } from '@tidewire/config';
import type { IndexerChain } from './indexer/indexer';

/**
 * The worker's read-only view of the chain, over viem's fallback transport: every RPC in QIE_RPC_URLS in the given
 * order (rpc5, rpc1, rpc2, rpc3, rpc4 on mainnet), each retried twice with a 10 s timeout, then the next one.
 * The worker holds no key and sends no transaction.
 */
export function createClient(env: Pick<WorkerEnv, 'CHAIN_ID' | 'QIE_RPC_URLS'>) {
  return publicClient(env.CHAIN_ID, { rpcUrls: env.QIE_RPC_URLS });
}
export type ChainClient = ReturnType<typeof createClient>;

export function createIndexerChain(client: ChainClient): IndexerChain {
  return {
    getBlockNumber: () => client.getBlockNumber(),
    async getRouterLogs(address, from, to) {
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
    async getBlockTime(blockNumber) {
      const block = await client.getBlock({ blockNumber });
      return new Date(Number(block.timestamp) * 1000);
    },
  };
}

/** What the reconciler needs from the chain: the head, and a receipt (null when the transaction is unknown). */
export function createChainPort(client: ChainClient): ChainPort {
  return {
    getBlockNumber: () => client.getBlockNumber(),
    async getTransactionReceipt(hash) {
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
