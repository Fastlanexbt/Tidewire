import type { Wallet } from '@tidewire/db';
import { writeAudit } from '../audit';
import { assert, orgIdOf, userIdOf } from '../authz';
import type { Ctx } from '../context';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { orgClient, orgTransaction } from '../tenant';
import { consumeChallenge, createChallenge } from './challenge';
import type { ChallengeSite } from './challenge';
import type { LinkWalletBody, PatchWalletBody } from './schemas';

/**
 * Wallets of the active organization (API_SPECIFICATION §3 "Wallets"). Ownership of an external wallet is
 * proven by a signature over a server-issued, single-use challenge. All reads and writes go through
 * `forOrg`, so another organization's wallet is simply "not found".
 */

/** Invoices and links in these states are still waiting to be paid to the receiving wallet. */
const OPEN_INVOICE_STATUSES = ['SENT', 'VIEWED', 'PARTIALLY_PAID', 'OVERDUE'] as const;

export async function createWalletLinkChallenge(
  ctx: Ctx,
  site: ChallengeSite,
  address: string,
): Promise<{ message: string; nonce: string; expiresAt: Date }> {
  assert(ctx, 'wallets:manage');
  return createChallenge(ctx.db, ctx.clock, site, {
    purpose: 'wallet_link',
    address,
    userId: userIdOf(ctx),
    organizationId: orgIdOf(ctx),
  });
}

/** Verifies the signature and links the wallet as a VERIFIED external wallet of the organization. */
export async function linkWallet(
  ctx: Ctx,
  site: ChallengeSite,
  input: LinkWalletBody,
): Promise<Wallet> {
  assert(ctx, 'wallets:manage');
  const organizationId = orgIdOf(ctx);
  const userId = userIdOf(ctx);

  // Burns the nonce and checks the signature; any failure is one generic InvalidChallengeError.
  const { address, message } = await consumeChallenge(ctx.db, ctx.clock, site, {
    purpose: 'wallet_link',
    address: input.address,
    nonce: input.nonce,
    signature: input.signature,
    userId,
    organizationId,
  });

  return orgTransaction(ctx, organizationId, async (tx) => {
    const scoped = tx; // every query in an orgTransaction is already restricted to this organization
    const existing = await scoped.wallet.findFirst({
      where: { chainId: site.chainId, address: { equals: address, mode: 'insensitive' } },
    });
    if (existing) throw new ConflictError('This wallet is already linked to your account');

    const hasReceiving =
      (await scoped.wallet.count({ where: { chainId: site.chainId, isReceiving: true } })) > 0;
    // The first wallet of an organization becomes its receiving wallet unless told otherwise.
    const isReceiving = input.isReceiving ?? !hasReceiving;
    if (isReceiving) {
      await scoped.wallet.updateMany({
        where: { chainId: site.chainId, isReceiving: true },
        data: { isReceiving: false },
      });
    }
    const wallet = await tx.wallet.create({
      data: {
        organizationId,
        chainId: site.chainId,
        address,
        label: input.label,
        isReceiving,
        kind: 'EXTERNAL',
        verifiedAt: ctx.clock.now(),
        verificationSig: input.signature,
        linkedByUserId: userId,
      },
    });
    await writeAudit(tx, {
      organizationId,
      actor: ctx.actor,
      action: 'wallet.linked',
      targetType: 'Wallet',
      targetId: wallet.id,
      metadata: { address, label: input.label, isReceiving, signedMessage: message.length },
    });
    return wallet;
  });
}

export async function listWallets(ctx: Ctx): Promise<Wallet[]> {
  assert(ctx, 'org:read');
  return orgClient(ctx, orgIdOf(ctx)).wallet.findMany({ orderBy: { createdAt: 'asc' } });
}

export async function updateWallet(
  ctx: Ctx,
  walletId: string,
  patch: PatchWalletBody,
): Promise<Wallet> {
  assert(ctx, 'wallets:manage');
  const organizationId = orgIdOf(ctx);
  return orgTransaction(ctx, organizationId, async (tx) => {
    const scoped = tx;
    const wallet = await scoped.wallet.findUnique({ where: { id: walletId } });
    if (!wallet) throw new NotFoundError('Wallet not found');
    if (patch.isReceiving) {
      if (!wallet.verifiedAt)
        throw new ValidationError('Verify this wallet before using it to receive payments');
      await scoped.wallet.updateMany({
        where: { chainId: wallet.chainId, isReceiving: true, id: { not: wallet.id } },
        data: { isReceiving: false },
      });
    }
    const updated = await tx.wallet.update({
      where: { id: wallet.id },
      data: {
        ...(patch.label !== undefined ? { label: patch.label } : {}),
        ...(patch.isReceiving ? { isReceiving: true } : {}),
      },
    });
    await writeAudit(tx, {
      organizationId,
      actor: ctx.actor,
      action: 'wallet.updated',
      targetType: 'Wallet',
      targetId: wallet.id,
      metadata: { ...patch },
    });
    return updated;
  });
}

/** A wallet cannot be removed while open invoices, active links or pending intents still point at it. */
export async function deleteWallet(ctx: Ctx, walletId: string): Promise<void> {
  assert(ctx, 'wallets:manage');
  const organizationId = orgIdOf(ctx);
  await orgTransaction(ctx, organizationId, async (tx) => {
    const scoped = tx;
    const wallet = await scoped.wallet.findUnique({ where: { id: walletId } });
    if (!wallet) throw new NotFoundError('Wallet not found');

    if (wallet.isReceiving) {
      const [invoices, links, intents] = await Promise.all([
        scoped.invoice.count({ where: { status: { in: [...OPEN_INVOICE_STATUSES] } } }),
        scoped.paymentLink.count({ where: { status: 'ACTIVE' } }),
        scoped.payment.count({
          where: {
            direction: 'IN',
            status: { in: ['AWAITING_FUNDING', 'SETTLING'] },
            beneficiaryAddress: { equals: wallet.address, mode: 'insensitive' },
          },
        }),
      ]);
      if (invoices + links + intents > 0) {
        throw new ConflictError(
          'This is your receiving wallet and open invoices, payment links or payments still use it. Choose another receiving wallet first.',
        );
      }
    }
    await tx.wallet.delete({ where: { id: wallet.id } });
    await writeAudit(tx, {
      organizationId,
      actor: ctx.actor,
      action: 'wallet.deleted',
      targetType: 'Wallet',
      targetId: wallet.id,
      metadata: { address: wallet.address, label: wallet.label },
    });
  });
}
