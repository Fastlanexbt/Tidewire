import { emailOTPClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';

/**
 * The browser's Better Auth client (sign-in with an emailed code or a password, sign-out, verification email, password reset).
 * It talks to /api/auth/* on the same origin. The code is REQUESTED through POST /api/v1/auth/code (it has the send limits) and
 * VERIFIED with `authClient.signIn.emailOtp`. Account details are collected after sign-in, at /start.
 */
export const authClient = createAuthClient({ plugins: [emailOTPClient()] });
