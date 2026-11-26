import { randomBytes } from 'node:crypto';
import type { DbClient, Organization } from '@tidewire/db';
import { ConflictError, NotFoundError } from '../errors';
import { isHandleAvailable } from '../identity/handles';
import { ensureOrgAccounts } from '../ledger';
import { runInTransaction } from '../payments/tx';
import type { SignupDetails } from './schemas';

/**
 * Every signup creates an organization (ACCOUNT_TYPES.md §1): an Individual gets a PERSONAL organization with
 * exactly one member, a Business gets its own. The user becomes OWNER and the ledger accounts are created
 * through the ledger service. Idempotent: a user who already has a membership gets that organization back.
 *
 * Global accounts are post-hackathon and cannot be created here.
 */

export interface SignupResult {
  organization: Organization;
  /** False when the user already had an organization (a replay or a retry). */
  created: boolean;
}

/** `acme-studio-3f9a1c`: readable, ASCII, unique enough to need no lookup before inserting. */
export function slugFor(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'org'}-${randomBytes(3).toString('hex')}`;
}

export async function completeSignup(
  db: DbClient,
  userId: string,
  details: SignupDetails,
  opts: { name?: string } = {},
): Promise<SignupResult> {
  return runInTransaction(db, async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundError('User not found');

    const existing = await tx.membership.findFirst({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      include: { organization: true },
    });
    if (existing) return { organization: existing.organization, created: false };

    if (details.accountType === 'INDIVIDUAL') {
      if (!(await isHandleAvailable(tx, details.handle))) {
        throw new ConflictError('That handle is taken');
      }
    }

    const personalName = opts.name ?? user.name;
    try {
      await tx.user.update({
        where: { id: userId },
        data: {
          name: personalName,
          country: details.country,
          ...(details.accountType === 'INDIVIDUAL' ? { handle: details.handle } : {}),
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictError('That handle is taken');
      throw error;
    }

    const organization = await tx.organization.create({
      data: {
        name: details.accountType === 'INDIVIDUAL' ? personalName : details.businessName,
        slug: slugFor(details.accountType === 'INDIVIDUAL' ? details.handle : details.businessName),
        accountType: details.accountType,
        country: details.country,
      },
    });
    await tx.membership.create({
      data: { organizationId: organization.id, userId, role: 'OWNER' },
    });
    await ensureOrgAccounts(tx, organization.id);
    return { organization, created: true };
  });
}

/** Prisma's unique-constraint error code, without importing the runtime error class. */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002'
  );
}
