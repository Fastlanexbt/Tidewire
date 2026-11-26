import { getReceipt } from '@tidewire/core';
import { handler, toReceiptView } from '@/lib/api';
import { paymentIdParams } from '@/lib/api/public';
import { pdfResponse, renderReceiptPdf } from '@/lib/pdf/documents';

/** GET /api/v1/public/receipts/{paymentId}/pdf */
export const GET = handler({
  name: 'public.receipt.pdf',
  auth: 'public',
  rateLimit: { limit: 20, windowSeconds: 60 },
  params: paymentIdParams,
  async run({ params, deps }) {
    const receipt = toReceiptView(await getReceipt(deps.db, params.paymentId));
    return pdfResponse(await renderReceiptPdf(receipt), `receipt-${receipt.paymentId}.pdf`);
  },
});
