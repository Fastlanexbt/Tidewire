import { formatAmount } from '@tidewire/core/money';
import { batchTotals } from '@tidewire/core';
import type {
  BatchDetail,
  BatchLine,
  BatchTxParams,
  BatchValidation,
  RowError,
} from '@tidewire/core';
import { decimalToBigInt } from '@tidewire/db';
import type { Batch } from '@tidewire/db';
import type { MoneyView } from './views';

/** API shapes for batch payouts. Money is always `{ units, display }` strings; bigints never cross the wire. */

const money = (units: bigint): MoneyView => ({
  units: units.toString(),
  display: formatAmount(units),
});

export interface BatchView {
  id: string;
  name: string;
  status: string;
  rowCount: number;
  total: MoneyView;
  fee: MoneyView;
  senderPays: MoneyView;
  txHash: string | null;
  sourceFileName: string;
  createdAt: Date;
  submittedAt: Date | null;
  settledAt: Date | null;
}

export const toBatchView = (batch: Batch): BatchView => {
  const total = decimalToBigInt(batch.totalUnits);
  const fee = decimalToBigInt(batch.feeUnits);
  return {
    id: batch.id,
    name: batch.name,
    status: batch.status,
    rowCount: batch.rowCount,
    total: money(total),
    fee: money(fee),
    senderPays: money(total + fee),
    txHash: batch.txHash,
    sourceFileName: batch.sourceFileName,
    createdAt: batch.createdAt,
    submittedAt: batch.submittedAt,
    settledAt: batch.settledAt,
  };
};

export interface BatchLineView {
  id: string;
  /** 1-based position in the batch (the order of the file). */
  position: number;
  name: string;
  wallet: string;
  reference: string | null;
  amount: MoneyView;
  fee: MoneyView;
  status: string;
  failureCode: string | null;
  txHash: string | null;
}

export interface BatchDetailView extends BatchView {
  lines: BatchLineView[];
  counts: { completed: number; failed: number; open: number };
}

const FAILED = new Set(['FAILED', 'EXPIRED', 'CANCELLED', 'UNDER_REVIEW']);

const toLine = (line: BatchLine, index: number): BatchLineView => ({
  id: line.id,
  position: index + 1,
  name: line.recipient?.name ?? '',
  wallet: line.beneficiaryAddress,
  reference: line.description,
  amount: money(decimalToBigInt(line.amountUnits)),
  fee: money(decimalToBigInt(line.feeUnits)),
  status: line.status,
  failureCode: line.failureCode,
  txHash: line.txHash,
});

export const toBatchDetail = (batch: BatchDetail): BatchDetailView => ({
  ...toBatchView(batch),
  lines: batch.lines.map(toLine),
  counts: {
    completed: batch.lines.filter((l) => l.status === 'COMPLETED').length,
    failed: batch.lines.filter((l) => FAILED.has(l.status)).length,
    open: batch.lines.filter((l) => !FAILED.has(l.status) && l.status !== 'COMPLETED').length,
  },
});

export interface BatchTxView {
  chainId: number;
  router: string;
  token: string;
  batchRef: string;
  refs: string[];
  recipients: string[];
  amounts: string[];
  total: MoneyView;
  fee: MoneyView;
  senderPays: MoneyView;
}

export const toBatchTxView = (tx: BatchTxParams): BatchTxView => ({
  chainId: tx.chainId,
  router: tx.router,
  token: tx.token,
  batchRef: tx.batchRef,
  refs: tx.refs,
  recipients: tx.recipients,
  amounts: tx.amounts.map((a) => a.toString()),
  total: money(tx.totalUnits),
  fee: money(tx.feeUnits),
  senderPays: money(tx.senderPaysUnits),
});

export interface ValidatedRowView {
  row: number;
  name: string;
  email: string;
  wallet: string;
  amount: string;
  amountDisplay: string | null;
  reference: string;
  /** The wallet already belongs to one of the organization's recipients (otherwise one is created). */
  existingRecipient: boolean;
  errors: RowError[];
}

export interface BatchValidationView {
  rows: ValidatedRowView[];
  validCount: number;
  errorCount: number;
  /** The valid rows: what the recipients get, the router's fee on each line (summed) and what the sender pays. */
  total: MoneyView;
  fee: MoneyView;
  senderPays: MoneyView;
  feeBps: number;
  newRecipients: number;
}

export const toValidationView = (v: BatchValidation, payoutFeeBps: number): BatchValidationView => {
  const totals = batchTotals(
    v.rows.filter((r) => r.errors.length === 0).map((r) => r.amountUnits as bigint),
    payoutFeeBps,
  );
  return {
    rows: v.rows.map((r) => ({
      row: r.row,
      name: r.name,
      email: r.email,
      wallet: r.wallet,
      amount: r.amount,
      amountDisplay: r.amountUnits === null ? null : formatAmount(r.amountUnits),
      reference: r.reference,
      existingRecipient: r.recipientId !== null,
      errors: r.errors,
    })),
    validCount: v.validCount,
    errorCount: v.errorCount,
    total: money(totals.totalUnits),
    fee: money(totals.feeUnits),
    senderPays: money(totals.senderPaysUnits),
    feeBps: payoutFeeBps,
    newRecipients: v.rows.filter((r) => r.errors.length === 0 && r.recipientId === null).length,
  };
};
