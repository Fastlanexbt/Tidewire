import { createOrg, createOrgBody } from '@tidewire/core';
import { handler } from '@/lib/api';

/** POST /api/v1/orgs [I]: another organization for the signed-in user, who becomes its OWNER (ledger accounts seeded). */
export const POST = handler({
  name: 'orgs.create',
  auth: 'user',
  idempotent: true,
  body: createOrgBody,
  async run({ ctx, body }) {
    return { status: 201, body: await createOrg(ctx, body) };
  },
});
