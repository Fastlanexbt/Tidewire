import { handleParam, isHandleAvailable, validateHandle } from '@tidewire/core';
import { handler } from '@/lib/api';

/**
 * GET /api/v1/handles/{handle}/available: the @handle check on the register form. Always 200: an unusable
 * handle is an answer ("available": false, with a reason), not an error.
 */
export const GET = handler({
  name: 'handles.available',
  auth: 'public',
  rateLimit: { limit: 30, windowSeconds: 60, by: 'ip' },
  params: handleParam,
  async run({ params, deps }) {
    const check = validateHandle(params.handle);
    if (!check.ok) {
      return { body: { available: false, reason: check.reason, message: check.message } };
    }
    const free = await isHandleAvailable(deps.db, check.handle);
    return {
      body: free
        ? { available: true, handle: check.handle }
        : {
            available: false,
            handle: check.handle,
            reason: 'taken',
            message: 'That handle is taken',
          },
    };
  },
});
