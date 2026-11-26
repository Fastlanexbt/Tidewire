import { activeOrgBody, setActiveOrg } from '@tidewire/core';
import { handler, signedIn } from '@/lib/api';

/** POST /api/v1/me/active-org: switch the organization this session works in (members only). */
export const POST = handler({
  name: 'me.activeOrg',
  auth: 'user',
  body: activeOrgBody,
  async run({ ctx, body, session }) {
    return {
      body: await setActiveOrg(ctx, { orgId: body.orgId, sessionId: signedIn(session).session.id }),
    };
  },
});
