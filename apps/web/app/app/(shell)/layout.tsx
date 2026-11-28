import type { ReactNode } from 'react';
import { AppShell } from '@/components/app/app-shell';
import { Providers } from '@/components/providers';
import { requireUser } from '@/lib/server/require-session';
import { syncInBackgroundIfStale } from '@/lib/sync';

export const dynamic = 'force-dynamic';

/**
 * Every real /app page: the authoritative session check, then the shell around the page. The wallet providers (wagmi)
 * wrap the whole shell, so the wallet chip, the network banner and the pages that sign all share ONE connection.
 */
export default async function ShellLayout({ children }: { children: ReactNode }) {
  const { me } = await requireUser();
  // Production has no always-on worker: when the last good sync is older than a minute, catch up in the background after
  // this page has been sent (the page never waits for it).
  syncInBackgroundIfStale();
  return (
    <Providers>
      <AppShell
        user={{ name: me.user.name, email: me.user.email }}
        orgs={me.memberships.map((m) => ({ id: m.org.id, name: m.org.name, role: m.role }))}
        activeOrgId={me.activeOrgId}
      >
        {children}
      </AppShell>
    </Providers>
  );
}
