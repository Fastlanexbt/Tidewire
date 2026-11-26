import { challengeBody, createWalletLoginChallenge } from '@tidewire/core';
import { challengeSite, handler } from '@/lib/api';

/**
 * POST /api/v1/auth/wallet/challenge: the text a wallet signs to log in ("Continue with QIE Wallet").
 * Public, 10/min per IP. It reveals nothing about whether the address is linked to an account.
 */
export const POST = handler({
  name: 'auth.wallet.challenge',
  auth: 'public',
  rateLimit: { limit: 10, windowSeconds: 60, by: 'ip' },
  body: challengeBody,
  async run({ body, deps }) {
    return {
      body: await createWalletLoginChallenge(
        deps.db,
        deps.clock,
        challengeSite(deps),
        body.address,
      ),
    };
  },
});
