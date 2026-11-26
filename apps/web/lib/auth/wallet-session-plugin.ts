import { createAuthEndpoint, APIError } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import type { BetterAuthPlugin } from 'better-auth';
import { z } from 'zod';

/**
 * Lets OUR wallet-login route ask Better Auth to open a session for a user it has already authenticated by
 * signature ("Continue with QIE Wallet"). Verified against better-auth 1.7.27: this is the same two calls its
 * own SIWE plugin makes, `internalAdapter.createSession(userId)` then `setSessionCookie(ctx, ...)`.
 *
 * `SERVER_ONLY` endpoints are skipped by Better Auth's HTTP router (better-call `router.mjs`), so this can be
 * called only from server code through `auth.api.createWalletSession`, never over HTTP. Someone who could call
 * it over HTTP could sign in as anyone. A test asserts the HTTP route does not exist.
 */
export const tidewireWalletSession = () =>
  ({
    id: 'tidewire-wallet-session',
    endpoints: {
      createWalletSession: createAuthEndpoint(
        '/tidewire/wallet-session',
        {
          method: 'POST',
          body: z.object({ userId: z.string().min(1) }),
          metadata: { SERVER_ONLY: true },
        },
        async (ctx) => {
          const user = await ctx.context.internalAdapter.findUserById(ctx.body.userId);
          // The caller already checked, but a session is never created for an unverified email.
          if (!user || !user.emailVerified) {
            throw APIError.from('FORBIDDEN', {
              code: 'EMAIL_NOT_VERIFIED',
              message: 'Email not verified',
            });
          }
          const session = await ctx.context.internalAdapter.createSession(user.id);
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ ok: true });
        },
      ),
    },
  }) satisfies BetterAuthPlugin;
