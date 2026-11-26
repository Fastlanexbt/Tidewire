import type { Actor } from '../context';
import { EmailNotVerifiedError } from '../errors';

/**
 * Email verification gate (SECURITY_AND_COMPLIANCE.md §4): a signed-in user must have a verified email before
 * creating payments, invoices or any other money object. Every later milestone's create-service calls this.
 *
 * `strict` (what route handlers use) also refuses a user actor whose verification status is unknown. The
 * default only refuses an explicit `false`, so trusted internal callers that build an actor without a session
 * (jobs, seeds, tests) keep working. Non-user actors (indexer, system, public checkout) are not gated here.
 */
export function requireVerifiedEmail(ctx: { actor: Actor }, opts: { strict?: boolean } = {}): void {
  const { actor } = ctx;
  if (actor.kind !== 'user') return;
  if (actor.emailVerified === true) return;
  if (actor.emailVerified === undefined && !opts.strict) return;
  throw new EmailNotVerifiedError();
}
