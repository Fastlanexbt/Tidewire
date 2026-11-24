import { randomUUID } from 'node:crypto';
import type { DbClient, LedgerAccount } from '@tidewire/db';
import { Prisma, Side, decimalToBigInt } from '@tidewire/db';

export const LEDGER_CURRENCY = 'QUSDC';

/**
 * Ledger accounts (PAYMENT_ENGINE.md §5, cash basis per ADR-007). `scope: 'org'` accounts are created per
 * organization; `scope: 'platform'` accounts have a NULL organizationId. All amounts are QUSDC base units.
 */
export const ACCOUNT_DEFS = {
  'org:wallet_clearing': { side: Side.DEBIT, scope: 'org' }, // value delivered to / sent from the org's wallets (tracked, not custody)
  'org:revenue_collected': { side: Side.CREDIT, scope: 'org' }, // gross collections, recognised when the payment SETTLES (invoices and links)
  'org:payouts_sent': { side: Side.DEBIT, scope: 'org' }, // paid to recipients (individual transfers sent, for personal orgs)
  'org:fees_paid': { side: Side.DEBIT, scope: 'org' }, // Tidewire fees borne by the org
  'org:transfers_received': { side: Side.CREDIT, scope: 'org' }, // APPROVED: value received from another Tidewire user's TRANSFER
  'org:internal_transfers_out': { side: Side.DEBIT, scope: 'org' }, // APPROVED: sent to a sibling entity of the same group
  'org:internal_transfers_in': { side: Side.CREDIT, scope: 'org' }, // APPROVED: received from a sibling entity of the same group
  'platform:fee_revenue': { side: Side.CREDIT, scope: 'platform' }, // Tidewire fee income
  'platform:fee_clearing': { side: Side.DEBIT, scope: 'platform' }, // fees received in the treasury wallet
} as const;

export type AccountCode = keyof typeof ACCOUNT_DEFS;

export const ORG_ACCOUNT_CODES = (Object.keys(ACCOUNT_DEFS) as AccountCode[]).filter(
  (code) => ACCOUNT_DEFS[code].scope === 'org',
);

export interface AccountRef {
  code: AccountCode;
  /** null for platform accounts. */
  organizationId: string | null;
  currency?: string;
}

const keyOf = (r: AccountRef): string =>
  `${r.organizationId ?? ''}|${r.code}|${r.currency ?? LEDGER_CURRENCY}`;

/**
 * Accounts are never deleted or changed: their foreign keys are RESTRICT and their entries are append-only.
 * So an account's identity can be cached for the life of the process, which saves several round trips per
 * posting. (A rolled-back transaction can leave a cached id for a row that never committed; that is why
 * getAccounts() only trusts the cache for rows it created or saw OUTSIDE a transaction.)
 */
const cache = new Map<string, LedgerAccount>();
const CACHE_LIMIT = 20_000;

function assertScope(ref: AccountRef): void {
  const def = ACCOUNT_DEFS[ref.code];
  if ((def.scope === 'org') !== (ref.organizationId !== null)) {
    throw new Error(
      `Ledger account ${ref.code} is ${def.scope}-scoped; got organizationId=${ref.organizationId ?? 'null'}`,
    );
  }
}

const inTransaction = (db: DbClient): boolean => !('$transaction' in db);

/**
 * Finds, or lazily creates, every account in `refs` in at most three queries (read, one multi-row
 * INSERT ... ON CONFLICT DO NOTHING, read). ON CONFLICT means a concurrent creator can never abort the
 * surrounding transaction (a unique-violation error would poison it in Postgres).
 */
export async function getAccounts(
  db: DbClient,
  refs: readonly AccountRef[],
): Promise<Map<string, LedgerAccount>> {
  const wanted = new Map<string, AccountRef>();
  for (const r of refs) {
    assertScope(r);
    wanted.set(keyOf(r), r);
  }
  const found = new Map<string, LedgerAccount>();
  for (const k of wanted.keys()) {
    const hit = cache.get(k);
    if (hit) found.set(k, hit);
  }
  let missing = [...wanted.entries()].filter(([k]) => !found.has(k)).map(([, r]) => r);
  if (missing.length === 0) return found;

  const where = {
    OR: missing.map((r) => ({
      organizationId: r.organizationId,
      code: r.code,
      currency: r.currency ?? LEDGER_CURRENCY,
    })),
  };
  const read = async () => db.ledgerAccount.findMany({ where });
  const remember = (rows: LedgerAccount[]) => {
    for (const row of rows) {
      const k = `${row.organizationId ?? ''}|${row.code}|${row.currency}`;
      found.set(k, row);
      // Only cache what we are sure is committed: reads outside a transaction, or rows that already existed.
      if (!inTransaction(db) && cache.size < CACHE_LIMIT) cache.set(k, row);
    }
  };

  remember(await read());
  missing = missing.filter((r) => !found.has(keyOf(r)));
  if (missing.length > 0) {
    const values = missing.map(
      (r) =>
        Prisma.sql`(${randomUUID()}, ${r.organizationId}::text, ${r.code}, ${r.currency ?? LEDGER_CURRENCY}, ${ACCOUNT_DEFS[r.code].side}::"Side", now())`,
    );
    await db.$executeRaw`
      INSERT INTO "LedgerAccount" (id, "organizationId", code, currency, "normalSide", "createdAt")
      VALUES ${Prisma.join(values)}
      ON CONFLICT DO NOTHING`;
    remember(await read());
  }
  return found;
}

/** One account (see getAccounts for the batched form). */
export async function getAccount(
  db: DbClient,
  code: AccountCode,
  organizationId: string | null,
  currency: string = LEDGER_CURRENCY,
): Promise<LedgerAccount> {
  const ref = { code, organizationId, currency };
  const account = (await getAccounts(db, [ref])).get(keyOf(ref));
  if (!account) throw new Error(`Ledger account ${code} could not be created`);
  return account;
}

export const accountKey = keyOf;

/** Creates every account an organization needs (called when an organization is created). Idempotent. */
export async function ensureOrgAccounts(
  db: DbClient,
  organizationId: string,
): Promise<LedgerAccount[]> {
  const refs = ORG_ACCOUNT_CODES.map((code) => ({ code, organizationId }));
  const accounts = await getAccounts(db, refs);
  return refs.map((r) => accounts.get(keyOf(r)) as LedgerAccount);
}

/** Sum of debits and credits posted to an account, and its balance on the account's normal side. */
export async function accountBalance(
  db: DbClient,
  code: AccountCode,
  organizationId: string | null,
  currency: string = LEDGER_CURRENCY,
): Promise<{ debits: bigint; credits: bigint; balance: bigint }> {
  const account = await db.ledgerAccount.findFirst({ where: { organizationId, code, currency } });
  if (!account) return { debits: 0n, credits: 0n, balance: 0n };
  const rows = await db.ledgerEntry.groupBy({
    by: ['side'],
    where: { accountId: account.id },
    _sum: { amountUnits: true },
  });
  const total = (side: 'DEBIT' | 'CREDIT') => {
    const sumUnits = rows.find((r) => r.side === side)?._sum.amountUnits;
    return sumUnits ? decimalToBigInt(sumUnits) : 0n;
  };
  const debits = total('DEBIT');
  const credits = total('CREDIT');
  return {
    debits,
    credits,
    balance: account.normalSide === Side.DEBIT ? debits - credits : credits - debits,
  };
}
