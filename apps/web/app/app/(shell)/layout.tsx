import type { ReactNode } from 'react';
import { AppShell } from '@/components/app/app-shell';
import { Providers } from '@/components/providers';
import { accountOptions } from '@/lib/server/account-options';
import { requireAccount } from '@/lib/server/require-session';
import { syncInBackgroundIfStale } from '@/lib/sync';

export const dynamic = 'force-dynamic';

/**
 * Every Business page under /app: the authoritative session check, then the shell around the page. An Individual who
 * lands here (a typed address, an old bookmark) is sent to their own home before anything renders. The wallet providers
 * (wagmi) wrap the whole shell, so the wallet chip, the network banner and the pages that sign all share ONE connection.
 */
export default async function ShellLayout({ children }: { children: ReactNode }) {
  const { me } = await requireAccount('BUSINESS');
  // Production has no always-on worker: when the last good sync is older than 20 seconds, catch up in the background after
  // this page has been sent (the page never waits for it).
  syncInBackgroundIfStale();
  return (
    <Providers>
      <AppShell
        user={{ name: me.user.name, email: me.user.email }}
        orgs={me.memberships.map((m) => ({ id: m.org.id, name: m.org.name, role: m.role }))}
        activeOrgId={me.activeOrgId}
        accounts={accountOptions(me)}
      >
        {children}
      </AppShell>
    </Providers>
  );
}
