import type { DbClient } from '@tidewire/db';
import type { Clock } from '../context';
import { DomainError, EmailNotVerifiedError } from '../errors';
import { consumeChallenge, createChallenge } from './challenge';
import type { ChallengeSite } from './challenge';

/**
 * "Continue with QIE Wallet" (ACCOUNT_TYPES.md §2, API_SPECIFICATION §2, SECURITY T17).
 *
 * Only a wallet that is already LINKED and VERIFIED on exactly one user can log in. A brand-new visitor
 * registers first (so they pass email verification) and links the wallet during onboarding; this never
 * creates an account and never bypasses email verification.
 */

/** 401: the signature was valid but no Tidewire account is linked to this wallet (or several are). */
export class WalletNotLinkedError extends DomainError {
  constructor() {
    super(
      'wallet_not_linked',
      'No Tidewire account is linked to this wallet. Create an account first, then link your wallet.',
      401,
    );
  }
}

export function createWalletLoginChallenge(
  db: DbClient,
  clock: Clock,
  site: ChallengeSite,
  address: string,
) {
  return createChallenge(db, clock, site, { purpose: 'wallet_login', address });
}

/**
 * Verifies the signed challenge and returns the user to sign in. The caller (the route) then asks Better Auth
 * to create the session. Throws InvalidChallengeError, WalletNotLinkedError or EmailNotVerifiedError.
 */
export async function verifyWalletLogin(
  db: DbClient,
  clock: Clock,
  site: ChallengeSite,
  input: { address: string; signature: string; nonce: string },
): Promise<{ userId: string; address: string }> {
  const { address } = await consumeChallenge(db, clock, site, {
    purpose: 'wallet_login',
    address: input.address,
    nonce: input.nonce,
    signature: input.signature,
  });

  const wallets = await db.wallet.findMany({
    where: {
      chainId: site.chainId,
      address: { equals: address, mode: 'insensitive' },
      verifiedAt: { not: null },
      linkedByUserId: { not: null },
    },
    select: { linkedByUserId: true },
  });
  const userIds = [
    ...new Set(wallets.map((w) => w.linkedByUserId).filter((id): id is string => !!id)),
  ];
  const [userId] = userIds;
  if (userIds.length !== 1 || !userId) throw new WalletNotLinkedError();

  const user = await db.user.findUnique({ where: { id: userId }, select: { emailVerified: true } });
  if (!user) throw new WalletNotLinkedError();
  if (!user.emailVerified) throw new EmailNotVerifiedError();
  return { userId, address };
}
