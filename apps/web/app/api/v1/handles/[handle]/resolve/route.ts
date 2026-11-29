import { handleParam, resolveSendTarget } from '@tidewire/core';
import { handler } from '@/lib/api';

/**
 * GET /api/v1/handles/{handle}/resolve: who is behind a @handle, for the Send page. Signed in only, and rate limited per
 * person so it cannot be used to walk the list of handles. The answer is the display name and the primary wallet on this
 * network and nothing else (no email, country or other wallets). A handle that does not exist is 404; one that has no
 * wallet yet, or is the caller's own, is 422 with a message the page shows as it is.
 */
export const GET = handler({
  name: 'handles.resolve',
  auth: 'org',
  permission: 'payouts:create',
  rateLimit: { limit: 30, windowSeconds: 60, by: 'user' },
  params: handleParam,
  async run({ ctx, params, deps }) {
    const { chainId } = await deps.payoutConfig();
    const target = await resolveSendTarget(ctx, `@${params.handle}`, chainId);
    if (target.kind !== 'handle') {
      return { status: 422, body: { error: 'Enter a @handle' } };
    }
    return {
      body: {
        handle: target.handle,
        displayName: target.displayName,
        walletAddress: target.address,
      },
    };
  },
});
