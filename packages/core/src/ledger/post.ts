import { randomUUID } from 'node:crypto';
import type { DbClient } from '@tidewire/db';
import { bigIntToDecimal } from '@tidewire/db';
import { UnbalancedLedgerError } from '../errors';
import { LEDGER_CURRENCY, accountKey, getAccounts } from './accounts';
import type { AccountCode } from './accounts';

export interface PostingEntry {
  account: AccountCode;
  /** null for platform accounts. */
  organizationId: string | null;
  side: 'DEBIT' | 'CREDIT';
  /** Always > 0. */
  units: bigint;
}

export interface PostingInput {
  /** Unique per posting, for example "payment:{id}:settle". Posting the same key twice is a no-op. */
  idempotencyKey: string;
  paymentId?: string | null;
  description: string;
  occurredAt: Date;
  entries: readonly PostingEntry[];
}

export interface PostingResult {
  transactionId: string;
  /** false when the idempotency key already existed (nothing was written). */
  created: boolean;
}

/** Throws UnbalancedLedgerError unless total debits equal total credits (and every amount is positive). */
export function assertBalanced(entries: readonly PostingEntry[]): void {
  if (entries.length < 2) throw new RangeError('A ledger transaction needs at least two entries');
  let debits = 0n;
  let credits = 0n;
  for (const e of entries) {
    if (e.units <= 0n) throw new RangeError('Ledger entry amounts must be positive');
    if (e.side === 'DEBIT') debits += e.units;
    else credits += e.units;
  }
  if (debits !== credits) throw new UnbalancedLedgerError(debits, credits);
}

/**
 * Posts one balanced, idempotent ledger transaction (PAYMENT_ENGINE.md §5). The balance is checked here
 * BEFORE anything is written, and again by the database trigger at commit. The transaction row is claimed
 * with INSERT ... ON CONFLICT DO NOTHING, so two racing posts with the same key write exactly one.
 * Call it with the same `db` (transaction) handle as the state change that caused it.
 */
export async function post(db: DbClient, input: PostingInput): Promise<PostingResult> {
  assertBalanced(input.entries);

  // Resolve every account in one batch first: creating them never conflicts with the claim below.
  const accounts = await getAccounts(
    db,
    input.entries.map((e) => ({ code: e.account, organizationId: e.organizationId })),
  );
  const accountIdOf = (e: PostingEntry): string => {
    const account = accounts.get(accountKey({ code: e.account, organizationId: e.organizationId }));
    if (!account) throw new Error(`Ledger account ${e.account} could not be resolved`);
    return account.id;
  };

  const transactionId = randomUUID();
  const claimed = await db.$executeRaw`
    INSERT INTO "LedgerTransaction" (id, "idempotencyKey", "paymentId", description, "occurredAt", "createdAt")
    VALUES (${transactionId}, ${input.idempotencyKey}, ${input.paymentId ?? null}, ${input.description}, ${input.occurredAt}, now())
    ON CONFLICT ("idempotencyKey") DO NOTHING`;
  if (claimed === 0) {
    const existing = await db.ledgerTransaction.findUniqueOrThrow({
      where: { idempotencyKey: input.idempotencyKey },
    });
    return { transactionId: existing.id, created: false };
  }

  // One INSERT statement, so the deferred balance trigger sees every entry together.
  await db.ledgerEntry.createMany({
    data: input.entries.map((e) => ({
      transactionId,
      accountId: accountIdOf(e),
      side: e.side,
      amountUnits: bigIntToDecimal(e.units),
      currency: LEDGER_CURRENCY,
    })),
  });
  return { transactionId, created: true };
}
