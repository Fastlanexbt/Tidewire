import { createAuthClient } from 'better-auth/react';

/**
 * The browser's Better Auth client (sign-in, sign-out, verification email, password reset). It talks to
 * /api/auth/* on the same origin. Registration is NOT here: it goes through POST /api/v1/signup.
 */
export const authClient = createAuthClient();
