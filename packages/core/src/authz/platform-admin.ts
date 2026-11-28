import type { DbClient } from '@tidewire/db';

/**
 * Whether a signed-in user is a platform admin (`User.platformRole = PLATFORM_ADMIN`). There is no screen to grant it:
 * on a new deployment the founder sets it with one SQL statement (docs/DEPLOY.md). Used only by the admin-only test-email
 * route; every other admin feature (/admin) is after the hackathon.
 */
export async function isPlatformAdmin(db: DbClient, userId: string): Promise<boolean> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { platformRole: true } });
  return user?.platformRole === 'PLATFORM_ADMIN';
}
