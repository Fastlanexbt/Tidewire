import { listBatches } from '@tidewire/core';
import type { Metadata } from 'next';
import { BatchesView } from '@/components/batches/batches-view';
import { ErrorState } from '@/components/ui/empty-state';
import { toBatchView } from '@/lib/api';
import { requireUser, walletsFor } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'Batch payouts' };
export const dynamic = 'force-dynamic';

export default async function BatchesPage() {
  const signedIn = await requireUser();
  if (!signedIn.ctx) {
    return <ErrorState title="No organization" description="Create an organization first." />;
  }
  const [page, wallets, config] = await Promise.all([
    listBatches(signedIn.ctx, { limit: 10 }),
    walletsFor(signedIn),
    signedIn.deps.payoutConfig().catch(() => null),
  ]);
  return (
    <BatchesView
      recent={page.data.map(toBatchView)}
      linkedWallets={wallets.filter((w) => w.verified).map((w) => w.address)}
      payoutFeeBps={config?.payoutFeeBps ?? 0}
    />
  );
}
