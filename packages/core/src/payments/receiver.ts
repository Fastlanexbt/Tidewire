import type { DbClient } from '@tidewire/db';

export type ReceiverLookup =
  { kind: 'found'; organizationId: string } | { kind: 'none' } | { kind: 'ambiguous' };

/**
 * For a TRANSFER / INTERNAL_TRANSFER: which OTHER Tidewire organization owns the receiving wallet? Only a
 * VERIFIED wallet (the owner signed an ownership message) counts. Exactly one match is required; none means
 * the recipient is outside Tidewire, several means we cannot tell (no mirror is created).
 */
export async function findReceiverOrg(
  db: DbClient,
  chainId: number,
  address: string,
  senderOrganizationId: string,
): Promise<ReceiverLookup> {
  const wallets = await db.wallet.findMany({
    where: {
      chainId,
      address: { equals: address, mode: 'insensitive' },
      verifiedAt: { not: null },
      organizationId: { not: senderOrganizationId },
    },
    select: { organizationId: true },
  });
  const orgs = [...new Set(wallets.map((w) => w.organizationId))];
  if (orgs.length === 0) return { kind: 'none' };
  const [only] = orgs;
  return orgs.length === 1 && only
    ? { kind: 'found', organizationId: only }
    : { kind: 'ambiguous' };
}
