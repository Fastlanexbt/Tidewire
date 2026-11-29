import { listHistory } from '@tidewire/core';
import type { Metadata } from 'next';
import { ActionTiles } from '@/components/home/action-tiles';
import { HeroBalance } from '@/components/home/hero-balance';
import { RecentActivity } from '@/components/home/recent-activity';
import { ErrorState } from '@/components/ui/empty-state';
import { loadWalletHome, toHistoryPageView } from '@/lib/api';
import { requireUser } from '@/lib/server/require-session';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Home' };

/** How many items the home shows before "View all". */
const RECENT = 5;

/**
 * The Individual home (docs/HACKATHON_SCOPE.md §3): the @handle, the wallet chip and the account menu in the top row (the
 * shell draws it), one hero balance card, the four action tiles, and the last five items of the person's history. The frame
 * around it is in layout.tsx.
 */
export default async function IndividualHome() {
  const { ctx, me } = await requireUser();
  if (!ctx) return <ErrorState title="No account" description="Sign out and register again." />;
  const [wallet, recent] = await Promise.all([
    loadWalletHome(ctx),
    listHistory(ctx, { filter: 'all', limit: RECENT }),
  ]);
  const entries = toHistoryPageView(recent).data;
  return (
    <div className="mx-auto max-w-2xl space-y-8">
      {/* The shell shows the @handle as the page heading; a person without one still gets a heading. */}
      {me.user.handle ? null : <h1 className="sr-only">Home</h1>}
      <HeroBalance view={wallet} />
      <ActionTiles address={wallet.primary?.address ?? null} tokenSymbol={wallet.tokenSymbol} />
      <RecentActivity entries={entries} />
    </div>
  );
}
