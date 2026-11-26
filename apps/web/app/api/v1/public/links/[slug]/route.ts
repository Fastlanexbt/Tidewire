import { handler } from '@/lib/api';
import { loadPublicLink, slugParams } from '@/lib/api/public';

/** GET /api/v1/public/links/{slug}: what the payer sees (title, amount, whether it can still be paid). */
export const GET = handler({
  name: 'public.link',
  auth: 'public',
  params: slugParams,
  async run({ params, deps }) {
    return { body: await loadPublicLink(deps, params.slug) };
  },
});
