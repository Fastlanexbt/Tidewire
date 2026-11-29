import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';
import { accountOptions } from '@/lib/server/account-options';
import { requireAccount } from '@/lib/server/require-session';
import { syncInBackgroundIfStale } from '@/lib/sync';
import { IndividualShell } from './individual-shell';

/**
 * The server half of every Individual page (/home and /app/history): the authoritative session check, the account-type
 * check (a Business account is sent to /app), then the Individual shell. The wallet providers wrap the shell so the wallet
 * chip and the wallet pages share one connection, exactly as in the Business app.
 */
export async function IndividualFrame({ children }: { children: ReactNode }) {
  const { me } = await requireAccount('INDIVIDUAL');
  // Production has no always-on worker: catch up in the background after this page has been sent.
  syncInBackgroundIfStale();
  return (
    <Providers>
      <IndividualShell
        user={{ name: me.user.name, email: me.user.email }}
        handle={me.user.handle ?? null}
        accounts={accountOptions(me)}
      >
        {children}
      </IndividualShell>
    </Providers>
  );
}
