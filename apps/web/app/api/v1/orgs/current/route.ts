import { getCurrentOrg, patchOrgBody, updateCurrentOrg } from '@tidewire/core';
import { handler } from '@/lib/api';

/** GET /api/v1/orgs/current: the active organization (any member). */
export const GET = handler({
  name: 'orgs.current.get',
  auth: 'org',
  permission: 'org:read',
  async run({ ctx }) {
    return { body: await getCurrentOrg(ctx) };
  },
});

/** PATCH /api/v1/orgs/current: name, country, invoice prefix, approval threshold (OWNER or ADMIN). */
export const PATCH = handler({
  name: 'orgs.current.patch',
  auth: 'org',
  permission: 'org:update',
  body: patchOrgBody,
  async run({ ctx, body }) {
    return { body: await updateCurrentOrg(ctx, body) };
  },
});
