import { randomBytes } from 'node:crypto';
import type { DbClient } from '@tidewire/db';
import { getAddress, verifyMessage } from 'viem';
import type { Clock } from '../context';
import { InvalidChallengeError } from '../errors';

/**
 * Wallet challenges: the signed-message proofs behind "Continue with QIE Wallet" (login) and linking a wallet
 * to an organization (API_SPECIFICATION §2 and §3, SECURITY T17).
 *
 *  - The SERVER stores the challenge (address, chain, purpose, expiry) and rebuilds the exact message at
 *    verification time. The client sends only `{ address, signature, nonce }`, never the text that gets signed,
 *    so it cannot choose the domain, the chain or the statement.
 *  - A nonce is single-use and lives 10 minutes. It is consumed (burned) BEFORE the signature is checked, so
 *    a replayed signature is rejected whether or not it was valid.
 *  - Every failure is the same InvalidChallengeError, so a probe cannot tell which check failed.
 */

export const CHALLENGE_TTL_MS = 10 * 60 * 1000;

export type ChallengePurpose = 'wallet_login' | 'wallet_link';

export interface ChallengeSite {
  /** Host shown in the message (from APP_URL), for example "app.example.test" or "localhost:3000". */
  domain: string;
  /** Full app URL. */
  uri: string;
  /** The chain the app runs on (1990 in production, 31337 locally). */
  chainId: number;
}

export interface ChallengeInput {
  purpose: ChallengePurpose;
  address: string;
  userId?: string;
  organizationId?: string;
}

export interface ChallengeRecord {
  nonce: string;
  address: string;
  chainId: number;
  purpose: ChallengePurpose;
  issuedAt: Date;
  expiresAt: Date;
  organizationId?: string | null;
}

const STATEMENTS: Record<ChallengePurpose, string> = {
  wallet_login: 'Sign in to Tidewire. This does not cost anything and sends no transaction.',
  wallet_link:
    'Link this wallet to your Tidewire account. This does not cost anything and sends no transaction.',
};

/** EIP-4361 ("Sign-In with Ethereum") style text. Deterministic for a given record, so it can be rebuilt. */
export function buildChallengeMessage(site: ChallengeSite, rec: ChallengeRecord): string {
  const lines = [
    `${site.domain} wants you to sign in with your Ethereum account:`,
    getAddress(rec.address),
    '',
    STATEMENTS[rec.purpose],
    '',
    `URI: ${site.uri}`,
    'Version: 1',
    `Chain ID: ${rec.chainId}`,
    `Nonce: ${rec.nonce}`,
    `Issued At: ${rec.issuedAt.toISOString()}`,
    `Expiration Time: ${rec.expiresAt.toISOString()}`,
  ];
  if (rec.organizationId) lines.push('Resources:', `- tidewire:org:${rec.organizationId}`);
  return lines.join('\n');
}

/** Creates and stores a challenge. Returns the text the wallet must sign and when it stops being valid. */
export async function createChallenge(
  db: DbClient,
  clock: Clock,
  site: ChallengeSite,
  input: ChallengeInput,
): Promise<{ message: string; nonce: string; expiresAt: Date }> {
  const issuedAt = clock.now();
  const expiresAt = new Date(issuedAt.getTime() + CHALLENGE_TTL_MS);
  const nonce = randomBytes(16).toString('hex'); // 32 alphanumeric characters, as EIP-4361 requires
  const address = getAddress(input.address);
  await db.walletChallenge.create({
    data: {
      nonce,
      purpose: input.purpose,
      address: address.toLowerCase(),
      chainId: site.chainId,
      userId: input.userId ?? null,
      organizationId: input.organizationId ?? null,
      expiresAt,
      createdAt: issuedAt,
    },
  });
  const message = buildChallengeMessage(site, {
    nonce,
    address,
    chainId: site.chainId,
    purpose: input.purpose,
    issuedAt,
    expiresAt,
    organizationId: input.organizationId,
  });
  return { message, nonce, expiresAt };
}

export interface ConsumeInput {
  purpose: ChallengePurpose;
  address: string;
  nonce: string;
  signature: string;
  /** For linking: the challenge must have been issued to this user and organization. */
  userId?: string;
  organizationId?: string;
}

/**
 * Consumes the nonce (once, atomically) and verifies the signature over the rebuilt message.
 * Returns the checksummed address. Throws InvalidChallengeError for ANY failure.
 */
export async function consumeChallenge(
  db: DbClient,
  clock: Clock,
  site: ChallengeSite,
  input: ConsumeInput,
): Promise<{ address: string; message: string }> {
  let address: string;
  try {
    address = getAddress(input.address);
  } catch {
    throw new InvalidChallengeError();
  }
  const now = clock.now();

  // Burn first: only one request can ever flip usedAt from null, so a replay finds nothing to consume.
  const burned = await db.walletChallenge.updateMany({
    where: {
      nonce: input.nonce,
      purpose: input.purpose,
      address: address.toLowerCase(),
      chainId: site.chainId,
      usedAt: null,
      expiresAt: { gt: now },
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.organizationId ? { organizationId: input.organizationId } : {}),
    },
    data: { usedAt: now },
  });
  if (burned.count !== 1) throw new InvalidChallengeError();

  const row = await db.walletChallenge.findUniqueOrThrow({ where: { nonce: input.nonce } });
  const message = buildChallengeMessage(site, {
    nonce: row.nonce,
    address,
    chainId: row.chainId,
    purpose: input.purpose,
    issuedAt: row.createdAt,
    expiresAt: row.expiresAt,
    organizationId: row.organizationId,
  });

  let valid = false;
  try {
    valid = await verifyMessage({
      address: address as `0x${string}`,
      message,
      signature: input.signature as `0x${string}`,
    });
  } catch {
    valid = false; // a malformed signature is just an invalid one
  }
  if (!valid) throw new InvalidChallengeError();
  return { address, message };
}

/** Housekeeping for a job: deletes challenges that expired more than a day ago. */
export async function purgeExpiredChallenges(db: DbClient, clock: Clock): Promise<number> {
  const cutoff = new Date(clock.now().getTime() - 24 * 60 * 60 * 1000);
  const { count } = await db.walletChallenge.deleteMany({ where: { expiresAt: { lt: cutoff } } });
  return count;
}
