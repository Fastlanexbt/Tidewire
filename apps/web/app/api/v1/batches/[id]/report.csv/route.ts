import { batchReportCsv, getBatch } from '@tidewire/core';
import { handler } from '@/lib/api';
import { idParams } from '@/lib/api/params';

/** GET /api/v1/batches/{id}/report.csv: one row per line with its status and Transaction ID (CSV-injection safe). */
export const GET = handler({
  name: 'batches.report',
  auth: 'org',
  permission: 'payments:read',
  params: idParams,
  async run({ ctx, params }) {
    const batch = await getBatch(ctx, params.id);
    const name = batch.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60) || 'batch';
    return new Response(batchReportCsv(batch), {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="tidewire-batch-${name}.csv"`,
      },
    });
  },
});
