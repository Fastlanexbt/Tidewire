import type { Organization } from '@tidewire/db';
import { bigIntToDecimal, decimalToBigInt } from '@tidewire/db';
import { writeAudit } from '../audit';
import { assert, orgIdOf, requireVerifiedEmail, userIdOf } from '../authz';
import type { Ctx } from '../context';
import { NotFoundError } from '../errors';
import { ensureOrgAccounts } from '../ledger';
import { formatAmount, parseAmount } from '../money';
import { runInTransaction } from '../payments/tx';
import type { PatchOrgBody } from './schemas';
import { slugFor } from './signup';

/** Organizations (API_SPECIFICATION §3). Every organization gets its ledger accounts when it is created. */

export interface OrgView {
  id: string;
  name: string;
  slug: string;
  accountType: Organization['accountType'];
  country: string | null;
  invoicePrefix: string;
  status: Organization['status'];
  /** Payouts at or above this need approval; null = never. Money is a string, never a number. */
  approvalThresholdUnits: string | null;
  approvalThresholdDisplay: string | null;
  createdAt: Date;
}

export function toOrgView(org: Organization): OrgView {
  const threshold =
    org.approvalThresholdUnits === null ? null : decimalToBigInt(org.approvalThresholdUnits);
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    accountType: org.accountType,
    country: org.country,
    invoicePrefix: org.invoicePrefix,
    status: org.status,
    approvalThresholdUnits: threshold === null ? null : threshold.toString(),
    approvalThresholdDisplay: threshold === null ? null : formatAmount(threshold),
    createdAt: org.createdAt,
  };
}

/** POST /orgs: another BUSINESS organization for the signed-in user, who becomes its OWNER. */
export async function createOrg(
  ctx: Ctx,
  input: { name: string; country?: string },
): Promise<OrgView> {
  const userId = userIdOf(ctx);
  requireVerifiedEmail(ctx, { strict: true });
  const org = await runInTransaction(ctx.db, async (tx) => {
    const created = await tx.organization.create({
      data: {
        name: input.name,
        slug: slugFor(input.name),
        accountType: 'BUSINESS',
        country: input.country ?? null,
      },
    });
    await tx.membership.create({ data: { organizationId: created.id, userId, role: 'OWNER' } });
    await ensureOrgAccounts(tx, created.id);
    await writeAudit(tx, {
      organizationId: created.id,
      actor: ctx.actor,
      action: 'org.created',
      targetType: 'Organization',
      targetId: created.id,
      metadata: { name: created.name },
    });
    return created;
  });
  return toOrgView(org);
}

export async function getCurrentOrg(ctx: Ctx): Promise<OrgView> {
  assert(ctx, 'org:read');
  const org = await ctx.db.organization.findUnique({ where: { id: orgIdOf(ctx) } });
  if (!org) throw new NotFoundError('Organization not found');
  return toOrgView(org);
}

export async function updateCurrentOrg(ctx: Ctx, patch: PatchOrgBody): Promise<OrgView> {
  assert(ctx, 'org:update');
  const organizationId = orgIdOf(ctx);
  const org = await runInTransaction(ctx.db, async (tx) => {
    const before = await tx.organization.findUnique({ where: { id: organizationId } });
    if (!before) throw new NotFoundError('Organization not found');
    const updated = await tx.organization.update({
      where: { id: organizationId },
      data: {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.country !== undefined ? { country: patch.country } : {}),
        ...(patch.invoicePrefix !== undefined ? { invoicePrefix: patch.invoicePrefix } : {}),
        ...(patch.approvalThreshold !== undefined
          ? {
              approvalThresholdUnits:
                patch.approvalThreshold === null
                  ? null
                  : bigIntToDecimal(parseAmount(patch.approvalThreshold)),
            }
          : {}),
      },
    });
    await writeAudit(tx, {
      organizationId,
      actor: ctx.actor,
      action: 'org.updated',
      targetType: 'Organization',
      targetId: organizationId,
      metadata: { ...patch },
    });
    return updated;
  });
  return toOrgView(org);
}
