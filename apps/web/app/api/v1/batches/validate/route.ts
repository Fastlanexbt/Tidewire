import { BatchFileError, MAX_CSV_BYTES, validateBatch } from '@tidewire/core';
import { handler, toValidationView } from '@/lib/api';

/**
 * POST /api/v1/batches/validate (multipart, field `file`): checks a CSV and answers with every row and its errors.
 * Nothing is stored. At most 1 MB and 200 rows.
 */
export const POST = handler({
  name: 'batches.validate',
  auth: 'org',
  permission: 'payouts:create',
  rateLimit: { limit: 20, windowSeconds: 60, by: 'user' },
  async run({ ctx, req, deps }) {
    // The body is a multipart form, so the toolkit's JSON parser is not used; the size is checked before and after reading.
    if (Number(req.headers.get('content-length') ?? 0) > MAX_CSV_BYTES + 16 * 1024) {
      throw new BatchFileError('file_too_large', 'The file is larger than 1 MB');
    }
    let file: FormDataEntryValue | null;
    try {
      file = (await req.formData()).get('file');
    } catch {
      throw new BatchFileError('bad_csv', 'Upload a CSV file');
    }
    if (!(file instanceof File)) throw new BatchFileError('bad_csv', 'Upload a CSV file');
    if (file.size > MAX_CSV_BYTES)
      throw new BatchFileError('file_too_large', 'The file is larger than 1 MB');
    const result = await validateBatch(ctx, await file.text(), deps.chainId);
    return { body: toValidationView(result, (await deps.payoutConfig()).payoutFeeBps) };
  },
});
