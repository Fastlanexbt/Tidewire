import { randomUUID } from 'node:crypto';
import type { DbClient } from '@tidewire/db';
import { bigIntToDecimal, Prisma } from '@tidewire/db';
import { LEDGER_CURRENCY, accountKey, getAccounts } from './accounts';
import { assertBalanced } from './post';
import { outSettlementEntries, outSettlementKey } from './postings';

/**
 * The OUT settlement postings of MANY payments (the lines of a batch) in a handful of statements instead of one
 * transaction per payment. Exactly the same ledger transactions as `postOutSettlement` writes one by one: the same
 * idempotency key (`payment:{id}:settle`), the same entries, balanced before anything is written (and again by the
 * database trigger at commit). A payment that already has its posting is left alone, so a replay writes nothing.
 */

export interface BulkSettlement {
  paymentId: string;
  organizationId: string;
  amountUnits: bigint;
  feeUnits: bigint;
  occurredAt: Date;
}

export async function postOutSettlementsBulk(
  db: DbClient,
  items: readonly BulkSettlement[],
): Promise<Map<string, { transactionId: string; created: boolean }>> {
  const result = new Map<string, { transactionId: string; created: boolean }>();
  if (items.length === 0) return result;

  const existing = await db.ledgerTransaction.findMany({
    where: { idempotencyKey: { in: items.map((i) => outSettlementKey(i.paymentId)) } },
    select: { id: true, paymentId: true, idempotencyKey: true },
  });
  const done = new Map(existing.map((e) => [e.idempotencyKey, e.id]));
  const todo = items.filter((i) => !done.has(outSettlementKey(i.paymentId)));
  for (const i of items) {
    const id = done.get(outSettlementKey(i.paymentId));
    if (id) result.set(i.paymentId, { transactionId: id, created: false });
  }
  if (todo.length === 0) return result;

  const planned = todo.map((item) => {
    const entries = outSettlementEntries(item);
    assertBalanced(entries);
    return { item, entries, transactionId: randomUUID() };
  });
  const accounts = await getAccounts(
    db,
    planned.flatMap((p) =>
      p.entries.map((e) => ({ code: e.account, organizationId: e.organizationId })),
    ),
  );

  // Claim the transactions (ON CONFLICT DO NOTHING: a concurrent poster can never make this write twice).
  const values = planned.map(
    (p) =>
      Prisma.sql`(${p.transactionId}, ${outSettlementKey(p.item.paymentId)}, ${p.item.paymentId}, 'Payment sent', ${p.item.occurredAt}, now())`,
  );
  const claimed = await db.$queryRaw<{ id: string }[]>`
    INSERT INTO "LedgerTransaction" (id, "idempotencyKey", "paymentId", description, "occurredAt", "createdAt")
    VALUES ${Prisma.join(values)}
    ON CONFLICT ("idempotencyKey") DO NOTHING
    RETURNING id`;
  const won = new Set(claimed.map((c) => c.id));

  // One INSERT for every entry of every claimed transaction.
  await db.ledgerEntry.createMany({
    data: planned
      .filter((p) => won.has(p.transactionId))
      .flatMap((p) =>
        p.entries.map((e) => ({
          transactionId: p.transactionId,
          accountId: (
            accounts.get(accountKey({ code: e.account, organizationId: e.organizationId })) as {
              id: string;
            }
          ).id,
          side: e.side,
          amountUnits: bigIntToDecimal(e.units),
          currency: LEDGER_CURRENCY,
        })),
      ),
  });
  for (const p of planned) {
    if (won.has(p.transactionId)) {
      result.set(p.item.paymentId, { transactionId: p.transactionId, created: true });
    } else {
      // Lost the race: read the winner's id.
      const row = await db.ledgerTransaction.findUniqueOrThrow({
        where: { idempotencyKey: outSettlementKey(p.item.paymentId) },
        select: { id: true },
      });
      result.set(p.item.paymentId, { transactionId: row.id, created: false });
    }
  }
  return result;
}
