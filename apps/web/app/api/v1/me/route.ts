import { getMe, patchMeBody, updateMe } from '@tidewire/core';
import { handler, signedIn } from '@/lib/api';

/** GET /api/v1/me: the signed-in person, their memberships and the active organization. */
export const GET = handler({
  name: 'me.get',
  auth: 'user',
  verifiedEmail: false, // the page that tells an unverified user to verify needs to know who they are
  async run({ session, deps }) {
    const s = signedIn(session);
    return { body: await getMe(deps.db, s.user.id, s.session.activeOrganizationId) };
  },
});

/** PATCH /api/v1/me: change the display name. */
export const PATCH = handler({
  name: 'me.patch',
  auth: 'user',
  body: patchMeBody,
  async run({ ctx, body, session }) {
    return { body: await updateMe(ctx, body, signedIn(session).session.activeOrganizationId) };
  },
});
