import { decimalToBigInt } from '@tidewire/db';
import { toCsv } from '../csv';
import { formatAmount } from '../money';
import { TEMPLATE_HEADER, templateRows } from './validate';
import type { BatchDetail } from './service';

/** An amount as a plain decimal for a spreadsheet: "1250.50", no thousands separator, at least 2 decimals. */
export const plainAmount = (units: bigint): string => formatAmount(units).replace(/,/g, '');

/** The downloadable template (header + two example rows with placeholder wallets that fail validation if left in). */
export const batchTemplateCsv = (): string => toCsv(templateRows(), { bom: true });

const STATUS_WORDS: Record<string, string> = {
  AWAITING_FUNDING: 'Not sent yet',
  SETTLING: 'Confirming on QIE',
  SETTLED_ON_CHAIN: 'Confirmed on QIE',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
  UNDER_REVIEW: 'Under review',
};

/**
 * The batch report (API_SPECIFICATION §8): one row per line with its status and the Transaction ID. Every text cell
 * (names, references typed by the uploader) passes through the injection-safe writer.
 */
export function batchReportCsv(batch: BatchDetail): string {
  const rows: (string | number | bigint | null)[][] = [
    [
      'row',
      'name',
      ...TEMPLATE_HEADER.filter((h) => h !== 'name' && h !== 'amount'),
      'amount',
      'fee',
      'status',
      'transaction_id',
      'completed_at',
    ],
  ];
  batch.lines.forEach((line, index) => {
    const amount = decimalToBigInt(line.amountUnits);
    const fee = decimalToBigInt(line.feeUnits);
    rows.push([
      index + 1,
      line.recipient?.name ?? '',
      line.recipient?.email ?? '',
      line.beneficiaryAddress,
      line.description ?? '',
      plainAmount(amount),
      plainAmount(fee),
      STATUS_WORDS[line.status] ?? line.status,
      line.txHash ?? batch.txHash ?? '',
      line.completedAt ? line.completedAt.toISOString() : '',
    ]);
  });
  return toCsv(rows, { bom: true });
}
