import type { DbClient } from '@tidewire/db';
import { userIdOf } from '../authz';
import type { Ctx } from '../context';

/**
 * Onboarding is finished when the person has a wallet linked to one of their organizations, or deliberately
 * pressed "Continue" / "Skip for now" on the wallet step. A finished person is sent straight to their app on
 * every later sign-in; an unfinished one lands on the wallet step.
 */
export async function isOnboarded(db: DbClient, userId: string): Promise<boolean> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { onboardingCompletedAt: true },
  });
  if (user?.onboardingCompletedAt) return true;
  const wallets = await db.wallet.count({
    where: { organization: { memberships: { some: { userId } } } },
  });
  return wallets > 0;
}

/** Records that the person finished (or skipped) the wallet step. Idempotent: the first time is kept. */
export async function completeOnboarding(ctx: Ctx): Promise<{ done: true }> {
  const userId = userIdOf(ctx);
  await ctx.db.user.updateMany({
    where: { id: userId, onboardingCompletedAt: null },
    data: { onboardingCompletedAt: ctx.clock.now() },
  });
  return { done: true };
}
