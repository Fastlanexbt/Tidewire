import { completeOnboarding } from '@tidewire/core';
import { handler } from '@/lib/api';

/** POST /api/v1/me/onboarding: the person finished (or skipped) the wallet step, so sign-ins go straight to the app. */
export const POST = handler({
  name: 'me.onboarding',
  auth: 'user',
  async run({ ctx }) {
    return { body: await completeOnboarding(ctx) };
  },
});
