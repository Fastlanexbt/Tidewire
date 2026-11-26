import { verifyWalletLogin, walletLoginBody } from '@tidewire/core';
import { challengeSite, handler } from '@/lib/api';

/**
 * POST /api/v1/auth/wallet/login: "Continue with QIE Wallet". Verifies the signature over the server-issued
 * challenge (single-use nonce, 10 minutes, chain from the environment), requires the wallet to be linked and
 * verified on exactly one user whose email is verified, then asks Better Auth to open the session.
 * A replayed nonce is 401. This never creates an account and never bypasses email verification.
 */
export const POST = handler({
  name: 'auth.wallet.login',
  auth: 'public',
  rateLimit: { limit: 10, windowSeconds: 60, by: 'ip' },
  body: walletLoginBody,
  async run({ body, deps, req }) {
    const { userId } = await verifyWalletLogin(deps.db, deps.clock, challengeSite(deps), body);
    // SERVER_ONLY endpoint: sets the session cookie on the Response it returns.
    const sessionResponse = await deps.auth.api.createWalletSession({
      body: { userId },
      headers: req.headers,
      asResponse: true,
    });
    const headers = new Headers({ 'content-type': 'application/json' });
    for (const cookie of sessionResponse.headers.getSetCookie())
      headers.append('set-cookie', cookie);
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
  },
});
