import { listLinks } from '@tidewire/core';
import type { Metadata } from 'next';
import { LinksView } from '@/components/links/links-view';
import { ErrorState } from '@/components/ui/empty-state';
import { toLinkView } from '@/lib/api';
import { checkoutConfig } from '@/lib/server/public-checkout';
import { requireUser } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'Payment links' };
export const dynamic = 'force-dynamic';

export default async function LinksPage() {
  const { ctx, deps, active } = await requireUser();
  if (!ctx || !active)
    return <ErrorState title="No organization" description="Create an organization first." />;
  const [page, config] = await Promise.all([listLinks(ctx, { limit: 50 }), checkoutConfig(deps)]);
  const now = ctx.clock.now();
  return (
    <LinksView
      initial={{
        data: page.data.map((link) => toLinkView(link, deps.appUrl, now)),
        nextCursor: page.nextCursor,
      }}
      organizationName={active.org.name}
      feeBps={config?.feeBps ?? null}
    />
  );
}
