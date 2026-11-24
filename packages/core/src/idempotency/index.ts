import { createHash, randomUUID } from 'node:crypto';
import type { DbClient, Prisma } from '@tidewire/db';
import type { Clock } from '../context';
import { IdempotencyKeyReusedError, RequestInProgressError } from '../errors';

/**
 * Reusable HTTP idempotency (PAYMENT_ENGINE.md §6.1), for route handlers that create money objects.
 *
 *  - same key + same request  → the stored response is replayed (`replayed: true`), the handler is not run;
 *  - same key + different request → IdempotencyKeyReusedError (422 idempotency_key_reused);
 *  - same key while the first request is still running → RequestInProgressError (409 request_in_progress),
 *    for at most `lockSeconds` (30): a crashed first attempt can then be taken over;
 *  - a handler that throws releases the key so the client can retry.
 *
 * Call it OUTSIDE any transaction the handler opens (it claims the key with its own statements).
 */

export interface StoredResponse {
  code: number;
  body: unknown;
}

export interface IdempotencyOptions {
  /** "org:{orgId}" for authenticated routes, "public:{ipHash}" for public ones. */
  scope: string;
  /** The Idempotency-Key header (a UUID). */
  key: string;
  /** hashRequest(method, path, body). */
  requestHash: string;
  clock: Clock;
  lockSeconds?: number;
}

/** JSON with sorted keys and bigint as string, so equal requests always hash equally. */
export function canonicalJson(value: unknown): string {
  const normalize = (v: unknown): unknown => {
    if (typeof v === 'bigint') return v.toString();
    if (Array.isArray(v)) return v.map(normalize);
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, x]) => [k, normalize(x)]),
      );
    }
    return v;
  };
  return JSON.stringify(normalize(value));
}

export function hashRequest(method: string, path: string, body: unknown): string {
  return createHash('sha256')
    .update(`${method.toUpperCase()} ${path}\n${canonicalJson(body ?? null)}`)
    .digest('hex');
}

export async function withIdempotency(
  db: DbClient,
  opts: IdempotencyOptions,
  handler: () => Promise<StoredResponse>,
): Promise<StoredResponse & { replayed: boolean }> {
  const lockMs = (opts.lockSeconds ?? 30) * 1000;
  const now = opts.clock.now();
  const id = randomUUID();

  const claimed = await db.$executeRaw`
    INSERT INTO "IdempotencyKey" (id, scope, key, "requestHash", "lockedUntil", "createdAt")
    VALUES (${id}, ${opts.scope}, ${opts.key}, ${opts.requestHash}, ${new Date(now.getTime() + lockMs)}, now())
    ON CONFLICT (scope, key) DO NOTHING`;

  let ownId: string = id;
  if (claimed === 0) {
    const existing = await db.idempotencyKey.findUniqueOrThrow({
      where: { scope_key: { scope: opts.scope, key: opts.key } },
    });
    if (existing.requestHash !== opts.requestHash) throw new IdempotencyKeyReusedError();
    if (existing.responseCode !== null) {
      return { code: existing.responseCode, body: existing.responseBody, replayed: true };
    }
    if (existing.lockedUntil && existing.lockedUntil.getTime() > now.getTime())
      throw new RequestInProgressError();
    // The first attempt died without finishing and its lock expired: take it over (only one taker wins).
    const taken = await db.$executeRaw`
      UPDATE "IdempotencyKey" SET "lockedUntil" = ${new Date(now.getTime() + lockMs)}
      WHERE id = ${existing.id} AND "responseCode" IS NULL AND ("lockedUntil" IS NULL OR "lockedUntil" <= ${now})`;
    if (taken === 0) throw new RequestInProgressError();
    ownId = existing.id;
  }

  try {
    const response = await handler();
    await db.idempotencyKey.update({
      where: { id: ownId },
      data: {
        responseCode: response.code,
        responseBody: (response.body ?? null) as Prisma.InputJsonValue,
        lockedUntil: null,
      },
    });
    return { ...response, replayed: false };
  } catch (error) {
    // Release the key so the client can retry; the error itself is not cached.
    await db.idempotencyKey.deleteMany({ where: { id: ownId, responseCode: null } });
    throw error;
  }
}
