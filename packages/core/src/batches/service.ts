import type { Batch, DbClient, Payment, PaymentStatus, Recipient } from '@tidewire/db';
import { bigIntToDecimal, decimalToBigInt } from '@tidewire/db';
import { writeAudit } from '../audit';
import { assert, orgIdOf, requireVerifiedEmail, userIdOf } from '../authz';
import type { Ctx } from '../context';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { quoteFee } from '../payments/fees';
import type { PayoutConfig } from '../payments/payouts';
import { newRef } from '../payments/ref';
import { cancelBatchLines, reportBatchLines } from '../payments/state-machine';
import { createPaymentsBulk } from '../payments/state-machine-writes';
import { runInTransaction } from '../payments/tx';
import { orgClient } from '../tenant';
import type { CreateBatchBody, ListBatchesQuery } from './schemas';
import { BatchFileError, readBatchCsv, summarizeRows, validateRows } from './validate';
import type { BatchFacts, BatchValidation, ValidatedRow } from './validate';

/**
 * Batch payouts (API_SPECIFICATION §8, PAYMENT_ENGINE.md §3.3): upload a CSV, validate it (nothing is stored), create
 * the batch (the Batch, one BATCH_PAYOUT payment per line, and a recipient for every unknown wallet), sign ONE
 * `batchPayout` transaction, and let the indexer complete each line from its own `PayoutSettled` event and the batch
 * from `BatchSettled`. A batch is all-or-nothing on chain. There is no approval step in the hackathon build.
 */

// ── validation (reads, stores nothing) ─────────────────────────────────────────────────────────────

async function loadFacts(
  ctx: Ctx,
  chainId: number,
  wallets: readonly string[],
): Promise<BatchFacts> {
  const db = orgClient(ctx, orgIdOf(ctx));
  const [recipients, own] = await Promise.all([
    wallets.length === 0
      ? Promise.resolve([] as Recipient[])
      : db.recipient.findMany({
          where: {
            chainId,
            OR: wallets.map((w) => ({
              walletAddress: { equals: w, mode: 'insensitive' as const },
            })),
          },
        }),
    db.wallet.findMany({ where: { chainId }, select: { address: true } }),
  ]);
  return {
    recipients: new Map(
      recipients.map((r) => [
        r.walletAddress.toLowerCase(),
        { id: r.id, archived: r.archivedAt !== null },
      ]),
    ),
    ownWallets: new Set(own.map((w) => w.address.toLowerCase())),
  };
}

/** POST /batches/validate: the file's rows, each with its errors, and the totals of the valid ones. Nothing is stored. */
export async function validateBatch(
  ctx: Ctx,
  csvText: string,
  chainId: number,
): Promise<BatchValidation> {
  assert(ctx, 'payouts:create');
  const raw = readBatchCsv(csvText);
  const facts = await loadFacts(
    ctx,
    chainId,
    raw.map((r) => r.wallet.trim()).filter((w) => /^0x[0-9a-fA-F]{40}$/.test(w)),
  );
  return summarizeRows(validateRows(raw, facts));
}

export { BatchFileError };

// ── money and the on-chain call ────────────────────────────────────────────────────────────────────

export interface BatchTotals {
  totalUnits: bigint;
  /** The SUM of each line's own fee: the router charges per line, then moves the sum in one transfer. */
  feeUnits: bigint;
  senderPaysUnits: bigint;
}

export function batchTotals(amounts: readonly bigint[], payoutFeeBps: number): BatchTotals {
  let totalUnits = 0n;
  let feeUnits = 0n;
  for (const amount of amounts) {
    totalUnits += amount;
    feeUnits += quoteFee('OUT', amount, payoutFeeBps).feeUnits;
  }
  return { totalUnits, feeUnits, senderPaysUnits: totalUnits + feeUnits };
}

export interface BatchTxParams extends BatchTotals {
  chainId: number;
  router: string;
  token: string;
  batchRef: string;
  refs: string[];
  recipients: string[];
  amounts: bigint[];
}

export function batchTxParams(
  batch: Batch,
  lines: readonly Payment[],
  config: PayoutConfig,
): BatchTxParams {
  const amounts = lines.map((l) => decimalToBigInt(l.quotedAmountUnits));
  // The fee each line was quoted at is stored on the line, so a reload shows the same numbers the router will charge
  // (the router uses its live fee at execution; if that changed since, the transaction is refused, not mispriced).
  const feeBps = lines[0]?.feeBpsQuoted ?? config.payoutFeeBps;
  return {
    chainId: batch.chainId,
    router: config.router,
    token: batch.tokenAddress,
    batchRef: batch.ref,
    refs: lines.map((l) => l.ref),
    recipients: lines.map((l) => l.beneficiaryAddress),
    amounts,
    ...batchTotals(amounts, feeBps),
  };
}

// ── create ─────────────────────────────────────────────────────────────────────────────────────────

const isUniqueViolation = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'P2002';

function describeProblems(rows: readonly ValidatedRow[]): string {
  const bad = rows.filter((r) => r.errors.length > 0);
  const first = bad
    .slice(0, 3)
    .map((r) => `row ${r.row}: ${r.errors[0]?.message ?? 'invalid'}`)
    .join('; ');
  return `${bad.length} row${bad.length === 1 ? '' : 's'} cannot be paid (${first}${bad.length > 3 ? '; …' : ''})`;
}

export interface CreatedBatch {
  batch: Batch;
  lines: Payment[];
  tx: BatchTxParams;
}

/**
 * Re-validates every row on the server (the browser's check is a convenience), then creates the Batch and its lines
 * AWAITING_FUNDING in one transaction. Wallets the organization has no recipient for become recipients, flagged
 * `createdFromBatch`. Any invalid row refuses the whole batch: the person removes or fixes it and submits again.
 */
export async function createBatch(
  ctx: Ctx,
  input: CreateBatchBody,
  config: PayoutConfig,
): Promise<CreatedBatch> {
  assert(ctx, 'payouts:create');
  requireVerifiedEmail(ctx);
  const organizationId = orgIdOf(ctx);
  const userId = userIdOf(ctx);

  const db = orgClient(ctx, organizationId);
  const senderWallets = await db.wallet.count({
    where: { chainId: config.chainId, verifiedAt: { not: null } },
  });
  if (senderWallets === 0) {
    throw new ValidationError('Connect a wallet to your organization before sending payments');
  }

  const facts = await loadFacts(
    ctx,
    config.chainId,
    input.rows.map((r) => r.wallet.trim()).filter((w) => /^0x[0-9a-fA-F]{40}$/.test(w)),
  );
  const rows = validateRows(input.rows, facts);
  if (rows.some((r) => r.errors.length > 0)) throw new ValidationError(describeProblems(rows));

  const amounts = rows.map((r) => r.amountUnits as bigint);
  const totals = batchTotals(amounts, config.payoutFeeBps);

  try {
    return await runInTransaction(ctx.db, async (tx) => {
      const inner: Ctx = { ...ctx, db: tx };

      // Unknown wallets become recipients (one statement), then every wallet maps to a recipient id.
      const unknown = rows.filter((r) => r.recipientId === null);
      const made =
        unknown.length === 0
          ? []
          : await tx.recipient.createManyAndReturn({
              data: unknown.map((r) => ({
                organizationId,
                chainId: config.chainId,
                type: 'BUSINESS' as const,
                name: r.name,
                email: r.email === '' ? null : r.email,
                walletAddress: r.wallet,
                createdFromBatch: true,
              })),
            });
      const ids = new Map<string, string>(
        made.map((r) => [r.walletAddress.toLowerCase(), r.id] as const),
      );
      const recipientOf = (row: ValidatedRow): string =>
        row.recipientId ?? (ids.get(row.wallet.toLowerCase()) as string);

      const batch = await tx.batch.create({
        data: {
          organizationId,
          name: input.name,
          ref: newRef(),
          status: 'AWAITING_FUNDING',
          chainId: config.chainId,
          tokenAddress: config.token.address,
          rowCount: rows.length,
          validCount: rows.length,
          totalUnits: bigIntToDecimal(totals.totalUnits),
          feeUnits: bigIntToDecimal(totals.feeUnits),
          sourceFileName: input.fileName,
          validationReport: [],
          createdById: userId,
        },
      });
      const lines = await createPaymentsBulk(
        inner,
        rows.map((row) => ({
          organizationId,
          direction: 'OUT' as const,
          kind: 'BATCH_PAYOUT' as const,
          initialStatus: 'AWAITING_FUNDING' as const,
          chainId: config.chainId,
          tokenAddress: config.token.address,
          tokenSymbol: config.token.symbol,
          tokenDecimals: config.token.decimals,
          amountUnits: row.amountUnits as bigint,
          feeBps: config.payoutFeeBps,
          beneficiaryAddress: row.wallet,
          recipientId: recipientOf(row),
          batchId: batch.id,
          description: row.reference === '' ? undefined : row.reference,
          payoutMethod: 'WALLET' as const,
        })),
      );
      await writeAudit(tx, {
        organizationId,
        actor: ctx.actor,
        action: 'batch.create',
        targetType: 'Batch',
        targetId: batch.id,
        metadata: {
          rows: rows.length,
          newRecipients: made.length,
          totalUnits: totals.totalUnits.toString(),
        },
      });
      return { batch, lines, tx: batchTxParams(batch, lines, config) };
    });
  } catch (error) {
    // Two uploads created the same unknown wallet at once: the second one asks to be repeated.
    if (isUniqueViolation(error)) {
      throw new ConflictError(
        'A recipient in this file was just created elsewhere. Upload the file again.',
      );
    }
    throw error;
  }
}

// ── read ───────────────────────────────────────────────────────────────────────────────────────────

export type BatchLine = Payment & {
  recipient: { id: string; name: string; email: string | null } | null;
};
export type BatchDetail = Batch & { lines: BatchLine[] };

export async function getBatch(ctx: Ctx, id: string): Promise<BatchDetail> {
  assert(ctx, 'payments:read');
  const batch = await orgClient(ctx, orgIdOf(ctx)).batch.findUnique({
    where: { id },
    include: {
      payments: {
        include: { recipient: { select: { id: true, name: true, email: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      },
    },
  });
  if (!batch) throw new NotFoundError('Batch not found');
  const { payments, ...rest } = batch;
  return { ...rest, lines: payments };
}

export interface BatchPage {
  data: Batch[];
  nextCursor: string | null;
}

export async function listBatches(ctx: Ctx, query: ListBatchesQuery): Promise<BatchPage> {
  assert(ctx, 'payments:read');
  const rows = await orgClient(ctx, orgIdOf(ctx)).batch.findMany({
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, query.limit);
  return {
    data: page,
    nextCursor: rows.length > query.limit ? (page[page.length - 1]?.id ?? null) : null,
  };
}

// ── report the transaction, cancel ─────────────────────────────────────────────────────────────────

/**
 * POST /batches/{id}/submitted: the browser says it sent the one transaction. Every line goes to SETTLING and the batch
 * with it; nothing completes here (only the indexer can). If the indexer was faster than this call the batch already
 * carries the transaction and is simply returned.
 */
export async function reportBatchTx(ctx: Ctx, id: string, txHash: string): Promise<Batch> {
  assert(ctx, 'payouts:create');
  const organizationId = orgIdOf(ctx);
  const batch = await orgClient(ctx, organizationId).batch.findUnique({ where: { id } });
  if (!batch) throw new NotFoundError('Batch not found');
  if (batch.txHash !== null && batch.txHash.toLowerCase() === txHash.toLowerCase()) return batch;
  if (batch.status !== 'AWAITING_FUNDING') {
    throw new ConflictError(
      `This batch is ${batch.status.toLowerCase().replace(/_/g, ' ')} and cannot be reported`,
    );
  }
  return runInTransaction(ctx.db, async (tx) => {
    const inner: Ctx = { ...ctx, db: tx };
    await reportBatchLines(inner, id, txHash);
    // `updateMany` with the status in the filter: if the indexer completed the batch in the meantime, leave it be.
    await tx.batch.updateMany({
      where: { id, organizationId, status: 'AWAITING_FUNDING' },
      data: { status: 'SETTLING', txHash, submittedAt: ctx.clock.now() },
    });
    await writeAudit(tx, {
      organizationId,
      actor: ctx.actor,
      action: 'batch.submitted',
      targetType: 'Batch',
      targetId: id,
      metadata: { txHash },
    });
    return tx.batch.findUniqueOrThrow({ where: { id } });
  });
}

/** Cancels a batch nothing was signed for: its lines are cancelled with it. */
export async function cancelBatch(ctx: Ctx, id: string): Promise<Batch> {
  assert(ctx, 'payouts:create');
  const organizationId = orgIdOf(ctx);
  const batch = await orgClient(ctx, organizationId).batch.findUnique({ where: { id } });
  if (!batch) throw new NotFoundError('Batch not found');
  if (batch.status === 'CANCELLED') return batch;
  if (batch.status !== 'AWAITING_FUNDING') {
    throw new ConflictError('Only a batch that has not been signed yet can be cancelled');
  }
  return runInTransaction(ctx.db, async (tx) => {
    await cancelBatchLines({ ...ctx, db: tx }, id, 'batch cancelled by the sender');
    await tx.batch.updateMany({
      where: { id, organizationId, status: 'AWAITING_FUNDING' },
      data: { status: 'CANCELLED' },
    });
    await writeAudit(tx, {
      organizationId,
      actor: ctx.actor,
      action: 'batch.cancelled',
      targetType: 'Batch',
      targetId: id,
    });
    return tx.batch.findUniqueOrThrow({ where: { id } });
  });
}

// ── status from the lines ──────────────────────────────────────────────────────────────────────────

const OPEN: readonly PaymentStatus[] = ['AWAITING_FUNDING', 'SETTLING', 'SETTLED_ON_CHAIN'];

/**
 * Brings a batch's own status in line with its lines after one of them changed through a path other than
 * BatchSettled (the reconciler failed them, or they expired). COMPLETED is NOT decided here: only `BatchSettled` does
 * that. A batch whose lines all ended without completing is FAILED (or CANCELLED when every line was cancelled).
 */
export async function refreshBatchStatus(
  db: DbClient,
  batchId: string,
): Promise<'unchanged' | 'FAILED' | 'CANCELLED'> {
  const batch = await db.batch.findUnique({ where: { id: batchId }, select: { status: true } });
  if (
    !batch ||
    batch.status === 'COMPLETED' ||
    batch.status === 'FAILED' ||
    batch.status === 'CANCELLED'
  ) {
    return 'unchanged';
  }
  const lines = await db.payment.findMany({ where: { batchId }, select: { status: true } });
  if (
    lines.length === 0 ||
    lines.some((l) => OPEN.includes(l.status) || l.status === 'COMPLETED')
  ) {
    return 'unchanged';
  }
  const next = lines.every((l) => l.status === 'CANCELLED') ? 'CANCELLED' : 'FAILED';
  await db.batch.update({ where: { id: batchId }, data: { status: next } });
  return next;
}
