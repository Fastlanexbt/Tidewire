import type { ReactNode } from 'react';
import { AppShell } from '@/components/app/app-shell';
import { requireUser } from '@/lib/server/require-session';

export const dynamic = 'force-dynamic';

/** Every real /app page: the authoritative session check, then the shell around the page. */
export default async function ShellLayout({ children }: { children: ReactNode }) {
  const { me } = await requireUser();
  return (
    <AppShell
      user={{ name: me.user.name, email: me.user.email }}
      orgs={me.memberships.map((m) => ({ id: m.org.id, name: m.org.name, role: m.role }))}
      activeOrgId={me.activeOrgId}
    >
      {children}
    </AppShell>
  );
}
