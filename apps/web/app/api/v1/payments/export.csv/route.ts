import { decimalToBigInt } from '@tidewire/db';
import { csvCell, listPayments, listPaymentsQuery } from '@tidewire/core';
import { formatAmount } from '@tidewire/core/money';
import { counterpartyOf, handler } from '@/lib/api';

const plain = (units: bigint) => formatAmount(units).replace(/,/g, '');
const STATUS: Record<string, string> = {
  AWAITING_FUNDING: 'Awaiting payment',
  SETTLING: 'Confirming on QIE',
  SETTLED_ON_CHAIN: 'Confirmed on QIE',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
  UNDER_REVIEW: 'Under review',
  PENDING_APPROVAL: 'Needs approval',
  DRAFT: 'Draft',
};
const HEADER = [
  'date',
  'type',
  'counterparty',
  'reference',
  'status',
  'amount',
  'fee',
  'total',
  'token',
  'transaction_id',
  'completed_at',
];
const PAGE = 500;
const MAX_ROWS = 20_000;

/**
 * GET /api/v1/payments/export.csv?direction=&status=&from=&to=&q=: the same filters as the list, as a CSV file that is
 * written in pages (never the whole table in memory). Every text cell (names, references typed by other people) is
 * CSV-injection safe. Amounts are plain decimals; for an incoming payment `total` is what the merchant received, for an
 * outgoing one what the sender paid.
 */
export const GET = handler({
  name: 'payments.export',
  auth: 'org',
  permission: 'reports:export',
  query: listPaymentsQuery,
  async run({ ctx, query }) {
    const encoder = new TextEncoder();
    let cursor: string | undefined;
    let sent = 0;
    let started = false;
    let done = false;
    const line = (cells: (string | number | bigint | null)[]) =>
      `${cells.map(csvCell).join(',')}\r\n`;

    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (done) return controller.close();
        let out = started ? '' : `\uFEFF${line(HEADER)}`;
        started = true;
        const page = await listPayments(ctx, { ...query, limit: PAGE, cursor });
        for (const p of page.data) {
          out += line([
            p.createdAt.toISOString(),
            p.direction === 'IN' ? 'Incoming' : 'Outgoing',
            counterpartyOf(p) ?? '',
            p.description ?? '',
            STATUS[p.status] ?? p.status,
            plain(decimalToBigInt(p.amountUnits)),
            plain(decimalToBigInt(p.feeUnits)),
            plain(decimalToBigInt(p.netUnits)),
            p.tokenSymbol,
            p.txHash ?? '',
            p.completedAt ? p.completedAt.toISOString() : '',
          ]);
        }
        sent += page.data.length;
        cursor = page.nextCursor ?? undefined;
        if (!cursor || sent >= MAX_ROWS) done = true;
        controller.enqueue(encoder.encode(out));
      },
    });
    return new Response(stream, {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': 'attachment; filename="tidewire-payments.csv"',
      },
    });
  },
});
