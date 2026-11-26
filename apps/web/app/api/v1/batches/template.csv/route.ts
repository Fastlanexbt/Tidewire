import { batchTemplateCsv } from '@tidewire/core';
import { handler } from '@/lib/api';

/** GET /api/v1/batches/template.csv: the header and two example rows (their wallets are placeholders that fail validation). */
export const GET = handler({
  name: 'batches.template',
  auth: 'org',
  permission: 'payouts:create',
  async run() {
    return new Response(batchTemplateCsv(), {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': 'attachment; filename="tidewire-batch-template.csv"',
      },
    });
  },
});
