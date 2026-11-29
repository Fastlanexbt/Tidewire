import type { Recipient } from '@tidewire/db';
import { getAddress, isAddress } from 'viem';
import { assert, orgIdOf, userIdOf } from '../authz';
import type { Ctx } from '../context';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { validateHandle } from '../identity/handles';
import { createRecipient, updateRecipient } from '../recipients/service';
import { orgClient } from '../tenant';

/**
 * Sending money from an Individual account (ACCOUNT_TYPES.md §6, "Send money: to @handle or wallet address"). This file
 * only answers WHO the money goes to. The payment itself is the existing payout path (quote, create, sign, report), which
 * pays a saved Recipient: so a valid target becomes a Recipient of the person's own account, found or created, and the
 * normal payout code takes it from there. There is no second way to move money.
 */

export type SendTarget =
  | {
      kind: 'handle';
      handle: string;
      /** The account's display name: all that is ever shown of the person besides their @handle and wallet. */
      displayName: string;
      address: string;
    }
  | { kind: 'address'; address: string };

const shortAddress = (a: string): string => `${a.slice(0, 6)}…${a.slice(-4)}`;

const FORMAT_HELP =
  'Enter a @handle (3 to 20 letters, numbers or underscores) or a wallet address that starts with 0x.';

/** True when the address is one of the signed-in person's own wallets (on any chain: a self-payment either way). */
async function isOwnWallet(ctx: Ctx, address: string): Promise<boolean> {
  const count = await orgClient(ctx, orgIdOf(ctx)).wallet.count({
    where: { address: { equals: address, mode: 'insensitive' } },
  });
  return count > 0;
}

/**
 * Turns what the person typed into a checked target. A @handle resolves to that account's primary wallet on this chain:
 * the verified receiving wallet, else the oldest verified one. Nothing private is read or returned: not the email, the
 * country, the other wallets or the account type.
 */
export async function resolveSendTarget(
  ctx: Ctx,
  input: string,
  chainId: number,
): Promise<SendTarget> {
  assert(ctx, 'payouts:create');
  const typed = input.trim();

  if (/^0x/i.test(typed)) {
    if (!isAddress(typed, { strict: false })) {
      throw new ValidationError(
        'That is not a valid wallet address. It starts with 0x and is 42 characters long.',
      );
    }
    const address = getAddress(typed);
    if (await isOwnWallet(ctx, address)) {
      throw new ValidationError(
        'That is one of your own wallets. You cannot send money to yourself.',
      );
    }
    return { kind: 'address', address };
  }

  const check = validateHandle(typed);
  if (!check.ok)
    throw new ValidationError(check.reason === 'reserved' ? check.message : FORMAT_HELP);

  const user = await ctx.db.user.findUnique({
    where: { handle: check.handle },
    select: {
      id: true,
      name: true,
      memberships: {
        select: {
          organization: {
            select: {
              accountType: true,
              wallets: {
                where: { chainId, verifiedAt: { not: null } },
                select: { address: true, isReceiving: true, createdAt: true },
              },
            },
          },
        },
      },
    },
  });
  if (!user) throw new NotFoundError(`No one has the handle @${check.handle}`);
  if (user.id === userIdOf(ctx)) {
    throw new ValidationError('That is your own @handle. You cannot send money to yourself.');
  }

  const wallets = user.memberships
    .filter((m) => m.organization.accountType === 'INDIVIDUAL')
    .flatMap((m) => m.organization.wallets)
    .sort(
      (a, b) =>
        Number(b.isReceiving) - Number(a.isReceiving) ||
        a.createdAt.getTime() - b.createdAt.getTime(),
    );
  const primary = wallets[0];
  if (!primary) {
    throw new ValidationError(
      `@${check.handle} has not connected a wallet yet, so they cannot receive a payment.`,
    );
  }
  if (await isOwnWallet(ctx, primary.address)) {
    throw new ValidationError('That wallet is one of your own. You cannot send money to yourself.');
  }
  return {
    kind: 'handle',
    handle: check.handle,
    displayName: user.name,
    address: getAddress(primary.address),
  };
}

/**
 * The saved Recipient the payout flow pays for this target: an existing one for the same wallet (brought back if it was
 * archived), otherwise a new one named after the person. Safe to call twice for the same target.
 */
export async function ensureSendRecipient(
  ctx: Ctx,
  chainId: number,
  target: SendTarget,
): Promise<Recipient> {
  assert(ctx, 'payouts:create');
  assert(ctx, 'recipients:manage');
  const find = () =>
    orgClient(ctx, orgIdOf(ctx)).recipient.findFirst({
      where: { chainId, walletAddress: { equals: target.address, mode: 'insensitive' } },
    });

  const existing = await find();
  if (existing) {
    return existing.archivedAt ? updateRecipient(ctx, existing.id, { restore: true }) : existing;
  }
  const name =
    target.kind === 'handle'
      ? `${target.displayName} (@${target.handle})`.slice(0, 120)
      : `Wallet ${shortAddress(target.address)}`;
  try {
    return await createRecipient(ctx, chainId, {
      type: 'INDIVIDUAL',
      name,
      walletAddress: getAddress(target.address),
    });
  } catch (error) {
    // Two requests for the same new target: the other one won, use its row.
    if (error instanceof ConflictError) {
      const raced = await find();
      if (raced) return raced;
    }
    throw error;
  }
}
