import { ensureSendRecipient, resolveSendTarget, sendTargetBody } from '@tidewire/core';
import { handler, toRecipientView } from '@/lib/api';

/**
 * POST /api/v1/send/recipient {to}: the first step of Send for an Individual. `to` is a @handle or a wallet address; it is
 * checked (valid, not your own wallet, a handle that exists and has a wallet) and turned into a saved Recipient of the
 * caller's own account, which the normal payout endpoints (quote, create, submitted) then pay. Saying the same target twice
 * returns the same Recipient. This creates no payment and moves no money.
 */
export const POST = handler({
  name: 'send.recipient',
  auth: 'org',
  permission: 'payouts:create',
  rateLimit: { limit: 30, windowSeconds: 60, by: 'user' },
  body: sendTargetBody,
  async run({ ctx, body, deps }) {
    const { chainId } = await deps.payoutConfig();
    const target = await resolveSendTarget(ctx, body.to, chainId);
    const recipient = await ensureSendRecipient(ctx, chainId, target);
    return {
      body: {
        target:
          target.kind === 'handle'
            ? { kind: 'handle', handle: target.handle, displayName: target.displayName }
            : { kind: 'address' },
        recipient: toRecipientView(recipient),
      },
    };
  },
});
