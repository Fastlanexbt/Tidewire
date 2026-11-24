import type { WorkerEnv } from '@tidewire/config';

export type LogFields = Record<string, unknown>;
export type Logger = (message: string, fields?: LogFields) => void;

/** One JSON object per line. Never pass secrets in `fields`. */
export const jsonLogger: Logger = (message, fields = {}) => {
  console.log(
    JSON.stringify({ level: 'info', time: new Date().toISOString(), msg: message, ...fields }),
  );
};

export interface RunningWorker {
  stop(): void;
}

/**
 * M0 placeholder: proves the worker boots with a validated environment and stays alive.
 * The chain indexer, reconciler and pg-boss jobs arrive in M6.
 */
export function startWorker(
  env: WorkerEnv,
  log: Logger = jsonLogger,
  heartbeatMs = 30_000,
): RunningWorker {
  log('worker.started', {
    chainId: env.CHAIN_ID,
    nodeEnv: env.NODE_ENV,
    rpcEndpoints: env.QIE_RPC_URLS.length,
    confirmations: env.CONFIRMATIONS,
    indexerMaxRange: env.INDEXER_MAX_RANGE,
    note: 'placeholder: indexer and jobs arrive in M6',
  });
  const timer = setInterval(() => log('worker.heartbeat'), heartbeatMs);
  return {
    stop() {
      clearInterval(timer);
      log('worker.stopped');
    },
  };
}
