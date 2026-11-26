import type { DbClient } from '@tidewire/db';

/** Organization roles. GROUP_ADMIN applies to the parent organization of a Global group (M12b). */
export type Role = 'OWNER' | 'ADMIN' | 'FINANCE' | 'VIEWER' | 'GROUP_ADMIN';

/**
 * Who is performing an action. The actor's `kind` decides which transitions it may trigger, so a caller
 * cannot claim to be the indexer: the context is built by trusted code (route handler, worker, admin).
 */
export type Actor =
  | {
      kind: 'user';
      userId: string;
      role: Role;
      /**
       * Whether the user's email is verified. The route toolkit ALWAYS sets it from the session. Money-object
       * creation refuses an explicit `false` (see requireVerifiedEmail); internal callers that omit it are
       * trusted code, not a session.
       */
      emailVerified?: boolean;
      ip?: string;
      userAgent?: string;
    }
  | { kind: 'admin'; userId: string; ip?: string; userAgent?: string }
  | { kind: 'public' }
  | { kind: 'system' }
  | { kind: 'indexer' }
  | { kind: 'reconciler' }
  | { kind: 'provider' };

export type ActorKind = Actor['kind'];

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

export interface Logger {
  info(fields: Record<string, unknown>, message?: string): void;
  warn(fields: Record<string, unknown>, message?: string): void;
  error(fields: Record<string, unknown>, message?: string): void;
}

export const noopLogger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Read-only view of the chain used by reconcilers. Implemented over viem in the worker (M6). */
export interface ChainPort {
  getBlockNumber(): Promise<bigint>;
  getTransactionReceipt(
    hash: string,
  ): Promise<{ status: 'success' | 'reverted'; blockNumber: bigint } | null>;
}

export interface JobSpec {
  name: string;
  data: Record<string, unknown>;
  /** At most one queued job per key (pg-boss singletonKey). */
  singletonKey?: string;
  startAfterSeconds?: number;
}

/**
 * Outbox: jobs are inserted with the SAME database handle as the state change, so a job exists if and
 * only if the transaction committed (pg-boss supports this; implemented in M6).
 */
export interface JobQueue {
  enqueue(db: DbClient, job: JobSpec): Promise<void>;
}

/** The service context (PAYMENT_ENGINE.md, M2 prompt): everything a core service needs. */
export interface Ctx {
  /** The root client; services open transactions on it (or reuse it when already inside one). */
  db: DbClient;
  actor: Actor;
  /** The organization the request is scoped to (user and public actors). */
  orgId?: string;
  clock: Clock;
  chain: ChainPort;
  logger: Logger;
  jobs: JobQueue;
}
