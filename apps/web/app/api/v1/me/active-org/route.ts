import { activeOrgBody, setActiveOrg } from '@tidewire/core';
import { handler, signedIn } from '@/lib/api';
import { lastAccountCookie } from '@/lib/server/last-account';

/**
 * POST /api/v1/me/active-org: switch the organization this session works in (members only). The choice is also remembered in
 * this browser, so the next sign-in lands on the same account.
 */
export const POST = handler({
  name: 'me.activeOrg',
  auth: 'user',
  body: activeOrgBody,
  async run({ ctx, body, session, deps }) {
    const result = await setActiveOrg(ctx, {
      orgId: body.orgId,
      sessionId: signedIn(session).session.id,
    });
    return {
      body: result,
      headers: {
        'set-cookie': lastAccountCookie(result.activeOrgId, deps.appUrl.startsWith('https://')),
      },
    };
  },
});
