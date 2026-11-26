import type { Prisma, Recipient } from '@tidewire/db';
import { writeAudit } from '../audit';
import { assert, orgIdOf } from '../authz';
import type { Ctx } from '../context';
import { ConflictError, NotFoundError } from '../errors';
import { orgClient, orgTransaction } from '../tenant';
import type { CreateRecipientBody, ListRecipientsQuery, PatchRecipientBody } from './schemas';

/**
 * Recipients of the active organization (API_SPECIFICATION §4): the people and companies it pays. Every query
 * runs through `forOrg`, so another organization's recipient is simply "not found". Recipient verification
 * (a signed ownership message) is after the hackathon; `verifiedAt` stays null and the UI never shows it.
 * A recipient is archived, never deleted, so old payments keep their counterparty.
 */

export interface RecipientPage {
  data: Recipient[];
  nextCursor: string | null;
}

const isUniqueViolation = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'P2002';

export async function listRecipients(ctx: Ctx, query: ListRecipientsQuery): Promise<RecipientPage> {
  assert(ctx, 'recipients:read');
  const db = orgClient(ctx, orgIdOf(ctx));
  const search = query.q?.trim();
  const where: Prisma.RecipientWhereInput = {
    archivedAt: query.status === 'archived' ? { not: null } : null,
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
            { walletAddress: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const rows = await db.recipient.findMany({
    where,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, query.limit);
  return {
    data: page,
    nextCursor: rows.length > query.limit ? (page[page.length - 1]?.id ?? null) : null,
  };
}

export async function getRecipient(ctx: Ctx, id: string): Promise<Recipient> {
  assert(ctx, 'recipients:read');
  const row = await orgClient(ctx, orgIdOf(ctx)).recipient.findUnique({ where: { id } });
  if (!row) throw new NotFoundError('Recipient not found');
  return row;
}

const duplicate = () =>
  new ConflictError('You already have a recipient with this wallet address (it may be archived)');

export async function createRecipient(
  ctx: Ctx,
  chainId: number,
  input: CreateRecipientBody,
): Promise<Recipient> {
  assert(ctx, 'recipients:manage');
  const organizationId = orgIdOf(ctx);
  try {
    return await orgTransaction(ctx, organizationId, async (tx) => {
      const existing = await tx.recipient.findFirst({
        where: { chainId, walletAddress: { equals: input.walletAddress, mode: 'insensitive' } },
        select: { id: true },
      });
      if (existing) throw duplicate();
      const recipient = await tx.recipient.create({
        data: {
          organizationId,
          chainId,
          type: input.type,
          name: input.name,
          email: input.email ?? null,
          country: input.country ?? null,
          walletAddress: input.walletAddress,
          notes: input.notes ?? null,
        },
      });
      await writeAudit(tx, {
        organizationId,
        actor: ctx.actor,
        action: 'recipient.created',
        targetType: 'Recipient',
        targetId: recipient.id,
        metadata: { walletAddress: recipient.walletAddress, type: recipient.type },
      });
      return recipient;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw duplicate(); // two creates raced past the check above
    throw e;
  }
}

/** Empty string clears an optional field; undefined leaves it alone. */
const clearable = (value: string | undefined): string | null | undefined =>
  value === undefined ? undefined : value === '' ? null : value;

export async function updateRecipient(
  ctx: Ctx,
  id: string,
  patch: PatchRecipientBody,
): Promise<Recipient> {
  assert(ctx, 'recipients:manage');
  const organizationId = orgIdOf(ctx);
  try {
    return await orgTransaction(ctx, organizationId, async (tx) => {
      const current = await tx.recipient.findUnique({ where: { id } });
      if (!current) throw new NotFoundError('Recipient not found');

      const addressChanged =
        patch.walletAddress !== undefined && patch.walletAddress !== current.walletAddress;
      if (addressChanged) {
        const taken = await tx.recipient.findFirst({
          where: {
            id: { not: id },
            chainId: current.chainId,
            walletAddress: { equals: patch.walletAddress, mode: 'insensitive' },
          },
          select: { id: true },
        });
        if (taken) throw duplicate();
      }

      const updated = await tx.recipient.update({
        where: { id },
        data: {
          ...(patch.type !== undefined ? { type: patch.type } : {}),
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.email !== undefined ? { email: clearable(patch.email) } : {}),
          ...(patch.country !== undefined ? { country: clearable(patch.country) } : {}),
          ...(patch.notes !== undefined ? { notes: clearable(patch.notes) } : {}),
          ...(patch.restore ? { archivedAt: null } : {}),
          // A new address is a different person's wallet until proven otherwise: verification starts over.
          ...(addressChanged ? { walletAddress: patch.walletAddress, verifiedAt: null } : {}),
        },
      });
      await writeAudit(tx, {
        organizationId,
        actor: ctx.actor,
        action: addressChanged ? 'recipient.wallet_changed' : 'recipient.updated',
        targetType: 'Recipient',
        targetId: id,
        metadata: {
          fields: Object.keys(patch),
          ...(addressChanged ? { from: current.walletAddress, to: patch.walletAddress } : {}),
        },
      });
      return updated;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw duplicate();
    throw e;
  }
}

/** Soft archive (DELETE /recipients/{id}): hidden from the list and from the send flow, history kept. */
export async function archiveRecipient(ctx: Ctx, id: string): Promise<Recipient> {
  assert(ctx, 'recipients:manage');
  const organizationId = orgIdOf(ctx);
  return orgTransaction(ctx, organizationId, async (tx) => {
    const current = await tx.recipient.findUnique({ where: { id } });
    if (!current) throw new NotFoundError('Recipient not found');
    if (current.archivedAt) return current; // already archived: idempotent
    const archived = await tx.recipient.update({
      where: { id },
      data: { archivedAt: ctx.clock.now() },
    });
    await writeAudit(tx, {
      organizationId,
      actor: ctx.actor,
      action: 'recipient.archived',
      targetType: 'Recipient',
      targetId: id,
    });
    return archived;
  });
}
