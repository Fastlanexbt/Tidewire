import { challengeBody, createWalletLinkChallenge } from '@tidewire/core';
import { challengeSite, handler } from '@/lib/api';

/**
 * POST /api/v1/wallets/challenge: the text to sign to prove you own a wallet you want to link to this
 * organization (EIP-4361 style, bound to the organization, the chain and a single-use 10-minute nonce).
 */
export const POST = handler({
  name: 'wallets.challenge',
  auth: 'org',
  permission: 'wallets:manage',
  body: challengeBody,
  async run({ ctx, body, deps }) {
    return { body: await createWalletLinkChallenge(ctx, challengeSite(deps), body.address) };
  },
});
