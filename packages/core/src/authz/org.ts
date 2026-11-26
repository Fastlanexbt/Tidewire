import type { Actor } from '../context';
import { ForbiddenError } from '../errors';

/** The organization a request is scoped to. Org-scoped services call this first; the route toolkit sets it. */
export function orgIdOf(ctx: { orgId?: string }): string {
  if (!ctx.orgId) throw new ForbiddenError('No active organization');
  return ctx.orgId;
}

/** The signed-in user's id, for services that act on behalf of a person (never for system actors). */
export function userIdOf(ctx: { actor: Actor }): string {
  if (ctx.actor.kind !== 'user' && ctx.actor.kind !== 'admin') {
    throw new ForbiddenError('A signed-in user is required');
  }
  return ctx.actor.userId;
}
