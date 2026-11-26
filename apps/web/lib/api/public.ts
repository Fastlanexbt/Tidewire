import {
  findPublicInvoice,
  findPublicLink,
  linkState,
  RateLimitedError,
  clientIp,
} from '@tidewire/core';
import type { RateRule } from '@tidewire/core';
import { formatAmount } from '@tidewire/core/money';
import { decimalToBigInt } from '@tidewire/db';
import { z } from 'zod';
import type { ApiDeps } from './deps';
import { toPaper } from './commerce-views';
import type { InvoicePaperData } from './commerce-views';
import type { MoneyView } from './views';

/**
 * What a visitor (nobody signed in) is allowed to see of an invoice or a payment link: the same view models serve the
 * /api/v1/public routes and the server-rendered /i and /p pages, so the page and the API cannot disagree.
 */

export interface PublicOrgView {
  name: string;
  logoUrl: string | null;
}

export interface PublicInvoiceView extends InvoicePaperData {
  publicId: string;
  organization: PublicOrgView;
  /** What the customer can still pay (the full outstanding amount: partial payments are not built). */
  payable: boolean;
}

export interface PublicLinkView {
  slug: string;
  title: string;
  description: string | null;
  amount: MoneyView;
  singleUse: boolean;
  expiresAt: Date | null;
  status: 'ACTIVE' | 'PAID' | 'EXPIRED' | 'DISABLED';
  organization: PublicOrgView;
}

export async function loadPublicInvoice(
  deps: Pick<ApiDeps, 'db' | 'clock'>,
  publicId: string,
): Promise<PublicInvoiceView> {
  const { invoice, org } = await findPublicInvoice(deps.db, publicId);
  const paper = toPaper(invoice, org.name, deps.clock.now());
  return {
    ...paper,
    publicId,
    organization: org,
    payable: invoice.status !== 'PAID' && invoice.status !== 'CANCELLED',
  };
}

export async function loadPublicLink(
  deps: Pick<ApiDeps, 'db' | 'clock'>,
  slug: string,
): Promise<PublicLinkView> {
  const { link, org } = await findPublicLink(deps.db, slug);
  const units = decimalToBigInt(link.amountUnits);
  return {
    slug: link.slug,
    title: link.title,
    description: link.description,
    amount: { units: units.toString(), display: formatAmount(units) },
    singleUse: link.singleUse,
    expiresAt: link.expiresAt,
    status: linkState(link, deps.clock.now()),
    organization: org,
  };
}

export const publicIdParams = z.object({ publicId: z.string().trim().min(8).max(40) });
export const slugParams = z.object({ slug: z.string().trim().min(4).max(40) });
export const paymentIdParams = z.object({ paymentId: z.string().trim().min(1).max(40) });

/** A payer may ask for at most this many intents per hour per invoice or link (on top of the per-IP default). */
export const INTENT_RULE: RateRule = { limit: 20, windowSeconds: 3600 };

export async function limitIntents(
  deps: Pick<ApiDeps, 'rateLimiter'>,
  req: Request,
  target: string,
): Promise<void> {
  const result = await deps.rateLimiter.check(
    `checkout.intent:${target}:${clientIp(req.headers)}`,
    INTENT_RULE,
  );
  if (!result.allowed) throw new RateLimitedError(result.retryAfterSeconds);
}
