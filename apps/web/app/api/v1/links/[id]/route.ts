import { getLink, patchLinkBody, updateLink } from '@tidewire/core';
import { handler, toLinkView } from '@/lib/api';
import { idParams } from '@/lib/api/params';

export const GET = handler({
  name: 'links.get',
  auth: 'org',
  permission: 'links:read',
  params: idParams,
  async run({ ctx, params, deps }) {
    return { body: toLinkView(await getLink(ctx, params.id), deps.appUrl, deps.clock.now()) };
  },
});

/** PATCH /api/v1/links/{id}: edit the title or description, change the expiry, or disable / re-enable the link. */
export const PATCH = handler({
  name: 'links.update',
  auth: 'org',
  permission: 'links:manage',
  params: idParams,
  body: patchLinkBody,
  async run({ ctx, params, body, deps }) {
    const link = await updateLink(ctx, params.id, body);
    return { body: toLinkView(link, deps.appUrl, deps.clock.now()) };
  },
});
