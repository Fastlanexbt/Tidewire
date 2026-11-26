import { NotFoundError, receivingWalletAddress } from '@tidewire/core';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { getApiDeps, readSession } from '@/lib/api';
import type { ApiDeps } from '@/lib/api';

/**
 * Server-side helpers of the public pages (/i, /p, /r). Nobody is signed in there, so these read only what a visitor
 * may see; a "not found" from the core becomes the page's 404 (the same for a draft, a typo and another tenant's id).
 */

/** Reads the request headers first, which is what makes the page dynamic (per request), then returns the deps. */
export async function publicPage(): Promise<{ deps: ApiDeps; requestHeaders: Headers }> {
  const requestHeaders = await headers();
  return { deps: getApiDeps(), requestHeaders };
}

export async function orNotFound<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
}

/** True when the visitor is signed in as a member of the organization (the sender looking at their own invoice). */
export async function isMemberOf(
  deps: ApiDeps,
  requestHeaders: Headers,
  organizationId: string,
): Promise<boolean> {
  const session = await readSession(deps.auth, requestHeaders);
  if (!session) return false;
  const membership = await deps.db.membership.findFirst({
    where: { userId: session.user.id, organizationId },
    select: { id: true },
  });
  return membership !== null;
}

/** The merchant's receiving wallet for a checkout page, so the page can refuse a payment from that same wallet. */
export async function merchantAddressFor(
  deps: ApiDeps,
  organizationId: string,
): Promise<string | null> {
  try {
    return await receivingWalletAddress(deps.db, organizationId);
  } catch {
    return null; // the page still works; the signing step checks again against the intent
  }
}

/** The fee and token the checkout shows before any intent exists (null when the QIE network cannot be reached). */
export async function checkoutConfig(deps: ApiDeps) {
  try {
    const config = await deps.payoutConfig();
    return {
      chainId: config.chainId,
      feeBps: config.collectionFeeBps,
      token: { address: config.token.address, symbol: config.token.symbol },
    };
  } catch {
    return null;
  }
}
