import { passwordProblem, PASSWORD_PROBLEM_MESSAGES } from '@tidewire/core';
import type { PrismaClient } from '@tidewire/db';
import type { EmailTransport } from '@tidewire/email';
import {
  LOGIN_CODE_MINUTES,
  sendLoginCodeEmail,
  sendResetPasswordEmail,
  sendVerifyEmail,
} from '@tidewire/email';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { emailOTP } from 'better-auth/plugins';
import { tidewireWalletSession } from './wallet-session-plugin';

/**
 * The Better Auth instance (email + password with REQUIRED email verification). Everything environment-specific
 * is passed in, so tests build one on the TEST database with an in-memory mailbox, and the app builds one from
 * its validated environment (see `./index.ts`).
 *
 * Deliberately NOT used: Better Auth's organization plugin (Organization, Membership and roles are our own
 * tables, ADR-006) and its two-factor plugin (post-hackathon).
 */

export interface AuthConfig {
  db: PrismaClient;
  secret: string;
  /** Public URL of the app, e.g. https://app.example.test (also the cookie and callback origin). */
  baseURL: string;
  transport: EmailTransport;
  production: boolean;
  /** Better Auth's own limiter for /api/auth/* (10 requests/minute/IP). Tests switch it off. */
  rateLimit?: boolean;
  /** Reports a failure that must not break the request (a mail outage). Never receives secrets. */
  onError?: (message: string, error: unknown) => void;
}

const SEVEN_DAYS = 7 * 24 * 60 * 60;
const PASSWORD_PATHS = new Set([
  '/sign-up/email',
  '/reset-password',
  '/change-password',
  '/set-password',
]);

export function createAuth(config: AuthConfig) {
  const report = config.onError ?? (() => undefined);

  return betterAuth({
    appName: 'Tidewire',
    baseURL: config.baseURL,
    secret: config.secret,
    database: prismaAdapter(config.db, { provider: 'postgresql' }),

    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 60 * 60,
      async sendResetPassword({ user, url }) {
        try {
          await sendResetPasswordEmail(config.transport, user.email, { name: user.name, url });
        } catch (error) {
          report('reset password email failed', error);
        }
      },
    },

    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true, // an unverified user who tries to sign in gets a fresh link
      autoSignInAfterVerification: true,
      expiresIn: 24 * 60 * 60,
      async sendVerificationEmail({ user, url }) {
        try {
          await sendVerifyEmail(config.transport, user.email, { name: user.name, url });
        } catch (error) {
          // A mail outage must not turn a signup into a 500; "Resend email" is on the verify page.
          report('verification email failed', error);
        }
      },
    },

    session: {
      expiresIn: SEVEN_DAYS, // SECURITY §4: 7-day rolling
      updateAge: 24 * 60 * 60,
      // Signed cookie copy of the session, so middleware can read emailVerified without a database call.
      cookieCache: { enabled: true, maxAge: 5 * 60 },
      additionalFields: {
        activeOrganizationId: { type: 'string', required: false, input: false },
      },
    },

    advanced: {
      useSecureCookies: config.production,
      // The database default (cuid) generates ids, as for every other table.
      database: { generateId: false },
      ipAddress: { ipAddressHeaders: ['x-forwarded-for', 'x-real-ip'] },
    },

    rateLimit: { enabled: config.rateLimit ?? config.production, window: 60, max: 10 },

    // Password signup goes through POST /api/v1/signup (it validates the account type, handle and password, calls Better
    // Auth server-side and creates the organization); the public Better Auth route would create a user with no
    // organization, so it is closed; `auth.api.signUpEmail` still works from our server code.
    // The sign-in code is SENT only through POST /api/v1/auth/code, which applies the per-email and per-IP limits and gives the
    // same answer for every address; the plugin's own public sender is closed (`auth.api.sendVerificationOTP` still works from our
    // server code). Every other email-OTP route that would send a code (password reset, email change) is closed too: the
    // code is for signing in, and verifying it is `POST /api/auth/sign-in/email-otp`.
    disabledPaths: [
      '/sign-up/email',
      '/email-otp/send-verification-otp',
      '/email-otp/request-password-reset',
      '/forget-password/email-otp',
      '/email-otp/request-email-change',
      '/email-otp/change-email',
      '/email-otp/reset-password',
    ],

    hooks: {
      // Defence in depth for the password policy: it applies to every path that sets a password, including
      // direct calls to `auth.api`, not only the forms.
      before: createAuthMiddleware(async (ctx) => {
        if (!PASSWORD_PATHS.has(ctx.path)) return;
        const body = (ctx.body ?? {}) as {
          password?: string;
          newPassword?: string;
          email?: string;
          name?: string;
        };
        const password = body.password ?? body.newPassword;
        if (typeof password !== 'string') return;
        const problem = passwordProblem(password, { email: body.email, name: body.name });
        if (problem) {
          throw APIError.from('UNPROCESSABLE_ENTITY', {
            code: 'PASSWORD_POLICY',
            message: PASSWORD_PROBLEM_MESSAGES[problem],
          });
        }
      }),
    },

    plugins: [
      tidewireWalletSession(),
      // Sign in with a six-digit emailed code (a new address becomes a new account when its first code is verified). Codes are
      // random, stored HASHED, single-use, valid for 10 minutes, and locked after 5 wrong attempts.
      emailOTP({
        otpLength: 6,
        expiresIn: LOGIN_CODE_MINUTES * 60,
        allowedAttempts: 5,
        storeOTP: 'hashed',
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== 'sign-in') return; // only sign-in codes exist here
          try {
            await sendLoginCodeEmail(config.transport, email, { code: otp });
          } catch (error) {
            // A mail outage must not turn the request into an error that tells anyone whether the address exists.
            report('sign-in code email failed', error);
          }
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
