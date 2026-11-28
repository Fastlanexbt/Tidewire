import { findPublicLink, linkState } from '@tidewire/core';
import { decimalToBigInt } from '@tidewire/db';
import { formatAmount } from '@tidewire/core/money';
import type { Metadata } from 'next';
import { CheckoutFrame } from '@/components/checkout/checkout-frame';
import { CheckoutPay } from '@/components/checkout/checkout-pay';
import { Unavailable } from '@/components/checkout/unavailable';
import { formatDateTimeUtc } from '@/lib/format';
import {
  checkoutConfig,
  merchantAddressFor,
  orNotFound,
  publicPage,
} from '@/lib/server/public-checkout';

export const metadata: Metadata = { title: 'Pay', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

/** /p/{slug}: the payer's page for one payment link: its title, description, amount and the shared checkout card. */
export default async function PublicLinkPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { deps } = await publicPage();
  const { link, org } = await orNotFound(() => findPublicLink(deps.db, slug));
  const state = linkState(link, deps.clock.now());
  const amount = decimalToBigInt(link.amountUnits);
  const config = state === 'ACTIVE' ? await checkoutConfig(deps) : null;
  const merchantAddress =
    state === 'ACTIVE' ? await merchantAddressFor(deps, link.organizationId) : null;

  return (
    <CheckoutFrame organizationName={org.name} logoUrl={org.logoUrl}>
      <section aria-labelledby="link-title" className="space-y-1">
        <h1 id="link-title" className="text-h1 font-semibold text-text">
          {link.title}
        </h1>
        {link.description ? <p className="text-body text-text-muted">{link.description}</p> : null}
        <p className="pt-2 text-[clamp(36px,6vw,52px)] font-semibold leading-none tracking-[-0.04em] text-text">
          <span className="t-amount">{formatAmount(amount)}</span> USD
        </p>
        {link.expiresAt && state === 'ACTIVE' ? (
          <p className="text-caption text-text-muted">
            Valid until {formatDateTimeUtc(link.expiresAt)}
          </p>
        ) : null}
      </section>

      {state === 'ACTIVE' ? (
        config ? (
          <CheckoutPay
            target={{ kind: 'link', slug }}
            quote={{ ...config, amountUnits: amount.toString(), merchantAddress }}
            organizationName={org.name}
            reusable={!link.singleUse}
          />
        ) : (
          <Unavailable reason="unreachable" />
        )
      ) : (
        <Unavailable
          reason={state === 'PAID' ? 'paid' : state === 'EXPIRED' ? 'expired' : 'disabled'}
        />
      )}
    </CheckoutFrame>
  );
}
