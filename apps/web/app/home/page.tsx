import { listHistory } from '@tidewire/core';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/app/page-header';
import { AddCash } from '@/components/home/add-cash';
import { BalanceCard } from '@/components/home/balance-card';
import { RecentActivity } from '@/components/home/recent-activity';
import { ButtonLink } from '@/components/ui/button-link';
import { ErrorState } from '@/components/ui/empty-state';
import { loadWalletHome, toHistoryPageView } from '@/lib/api';
import { requireUser } from '@/lib/server/require-session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Home' };

/** How many items the home shows before "View all". */
const RECENT = 5;

/**
 * The Individual home (docs/HACKATHON_SCOPE.md §3): the balance and primary wallet, the four things a wallet does (Send,
 * Receive, Swap, Add cash) and the last five items of the person's history. The frame around it is in layout.tsx.
 */
export default async function IndividualHome() {
  const { ctx, me } = await requireUser();
  if (!ctx) return <ErrorState title="No account" description="Sign out and register again." />;
  const [wallet, recent] = await Promise.all([
    loadWalletHome(ctx),
    listHistory(ctx, { filter: 'all', limit: RECENT }),
  ]);
  const entries = toHistoryPageView(recent).data;
  const title = me.user.handle ? `@${me.user.handle}` : me.user.name;
  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Home" title={title} description={me.user.email} />
      <BalanceCard view={wallet} />
      <section aria-label="Actions" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <ButtonLink href="/send" size="lg" full>
          Send
        </ButtonLink>
        <ButtonLink href="/receive" variant="secondary" size="lg" full>
          Receive
        </ButtonLink>
        <ButtonLink href="/swap" variant="secondary" size="lg" full>
          Swap
        </ButtonLink>
        <AddCash address={wallet.primary?.address ?? null} tokenSymbol={wallet.tokenSymbol} />
      </section>
      <RecentActivity entries={entries} />
    </div>
  );
}
