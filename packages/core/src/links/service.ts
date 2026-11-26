import { randomBytes } from 'node:crypto';
import type { PaymentLink } from '@tidewire/db';
import { bigIntToDecimal } from '@tidewire/db';
import { writeAudit } from '../audit';
import { assert, orgIdOf, requireVerifiedEmail, userIdOf } from '../authz';
import type { Ctx } from '../context';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { orgClient, orgTransaction } from '../tenant';
import type { CreateLinkBody, ListLinksQuery, PatchLinkBody } from './schemas';

/** Payment links of the active organization. A link is paid through the shared public checkout at /p/{slug}. */

/** 10 random URL-safe characters (60 bits): the public address of a link. */
export const newSlug = (): string => randomBytes(8).toString('base64url').slice(0, 10);

export async function createLink(ctx: Ctx, input: CreateLinkBody): Promise<PaymentLink> {
  assert(ctx, 'links:manage');
  requireVerifiedEmail(ctx);
  const organizationId = orgIdOf(ctx);
  const createdById = userIdOf(ctx);
  if (input.expiresAt && input.expiresAt.getTime() <= ctx.clock.now().getTime()) {
    throw new ValidationError('The expiry must be in the future');
  }
  return orgTransaction(ctx, organizationId, async (tx) => {
    const link = await tx.paymentLink.create({
      data: {
        organizationId,
        slug: newSlug(),
        title: input.title,
        description: input.description ?? null,
        amountUnits: bigIntToDecimal(input.amount),
        singleUse: input.singleUse,
        expiresAt: input.expiresAt ?? null,
        createdById,
      },
    });
    await writeAudit(tx, {
      organizationId,
      actor: ctx.actor,
      action: 'link.created',
      targetType: 'PaymentLink',
      targetId: link.id,
      metadata: { singleUse: link.singleUse },
    });
    return link;
  });
}

export interface LinkPage {
  data: PaymentLink[];
  nextCursor: string | null;
}

export async function listLinks(ctx: Ctx, query: ListLinksQuery): Promise<LinkPage> {
  assert(ctx, 'links:read');
  const rows = await orgClient(ctx, orgIdOf(ctx)).paymentLink.findMany({
    where: query.status ? { status: query.status } : {},
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, query.limit);
  return {
    data: page,
    nextCursor: rows.length > query.limit ? (page[page.length - 1]?.id ?? null) : null,
  };
}

export async function getLink(ctx: Ctx, id: string): Promise<PaymentLink> {
  assert(ctx, 'links:read');
  const link = await orgClient(ctx, orgIdOf(ctx)).paymentLink.findUnique({ where: { id } });
  if (!link) throw new NotFoundError('Link not found');
  return link;
}

/** Edit the title, description or expiry, or disable and re-enable a link. The amount is fixed once created. */
export async function updateLink(ctx: Ctx, id: string, patch: PatchLinkBody): Promise<PaymentLink> {
  assert(ctx, 'links:manage');
  const organizationId = orgIdOf(ctx);
  return orgTransaction(ctx, organizationId, async (tx) => {
    const current = await tx.paymentLink.findUnique({ where: { id } });
    if (!current) throw new NotFoundError('Link not found');
    if (patch.status === 'ACTIVE' && current.status === 'PAID') {
      throw new ConflictError('This link was already paid and cannot be re-enabled');
    }
    if (
      patch.status === 'ACTIVE' &&
      current.status === 'EXPIRED' &&
      patch.expiresAt === undefined
    ) {
      throw new ConflictError('This link expired. Set a new expiry to re-enable it');
    }
    const updated = await tx.paymentLink.update({
      where: { id },
      data: {
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.description !== undefined ? { description: patch.description || null } : {}),
        ...(patch.expiresAt !== undefined ? { expiresAt: patch.expiresAt } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
      },
    });
    await writeAudit(tx, {
      organizationId,
      actor: ctx.actor,
      action: patch.status === 'DISABLED' ? 'link.disabled' : 'link.updated',
      targetType: 'PaymentLink',
      targetId: id,
      metadata: { fields: Object.keys(patch) },
    });
    return updated;
  });
}
