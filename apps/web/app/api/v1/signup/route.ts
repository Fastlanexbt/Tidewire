import {
  completeSignup,
  ConflictError,
  isHandleAvailable,
  passwordProblem,
  PASSWORD_PROBLEM_MESSAGES,
  signupBody,
  ValidationError,
} from '@tidewire/core';
import { APIError } from 'better-auth/api';
import { handler } from '@/lib/api';

/**
 * POST /api/v1/signup: registration with onboarding merged in (Individual or Business; Global is post-hackathon).
 *
 * It validates everything first, asks Better Auth to create the user (which emails the verification link; the
 * user cannot sign in until they click it), then creates the organization. The response is the SAME whether or
 * not the email already had an account, so it cannot be used to discover who is registered.
 */
export const POST = handler({
  name: 'signup',
  auth: 'public',
  rateLimit: { limit: 10, windowSeconds: 60, by: 'ip' }, // API_SPECIFICATION §1: auth routes 10/min per IP
  body: signupBody,
  async run({ body, deps, req }) {
    const { name, email, password, ...details } = body;

    const problem = passwordProblem(password, { email, name });
    if (problem) throw new ValidationError(PASSWORD_PROBLEM_MESSAGES[problem]);
    if (
      details.accountType === 'INDIVIDUAL' &&
      !(await isHandleAvailable(deps.db, details.handle))
    ) {
      throw new ConflictError('That handle is taken');
    }

    let freshAccount = true;
    try {
      await deps.auth.api.signUpEmail({
        body: { name, email, password, callbackURL: '/continue' },
        headers: req.headers,
      });
    } catch (error) {
      // An already-registered email must look exactly like a new one (no account discovery).
      if (
        error instanceof APIError &&
        /already exists|USER_ALREADY_EXISTS/i.test(
          `${error.message} ${JSON.stringify(error.body ?? {})}`,
        )
      ) {
        freshAccount = false;
      } else {
        throw error;
      }
    }

    if (freshAccount) {
      const user = await deps.db.user.findUnique({ where: { email }, select: { id: true } });
      if (user) {
        try {
          await completeSignup(deps.db, user.id, details, { name });
        } catch (error) {
          // No half-made account: remove the user we just created so the person can try again.
          await deps.db.user.delete({ where: { id: user.id } }).catch(() => undefined);
          throw error;
        }
      }
    }
    return { status: 202, body: { status: 'verify_email', email } };
  },
});
