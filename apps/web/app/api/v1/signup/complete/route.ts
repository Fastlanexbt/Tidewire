import { completeSignup, signupCompleteBody, toOrgView } from '@tidewire/core';
import { handler, signedIn } from '@/lib/api';

/**
 * POST /api/v1/signup/complete: the recovery path. Signup normally creates the organization itself; this
 * finishes the job for a signed-in user who somehow has none. Idempotent: it returns the existing organization.
 */
export const POST = handler({
  name: 'signup.complete',
  auth: 'user',
  body: signupCompleteBody,
  async run({ body, session, deps }) {
    const { name, ...details } = body;
    const result = await completeSignup(deps.db, signedIn(session).user.id, details, { name });
    return {
      status: result.created ? 201 : 200,
      body: { organization: toOrgView(result.organization), created: result.created },
    };
  },
});
