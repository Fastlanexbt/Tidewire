'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CreateOrgForm } from '@/components/create-org-form';
import { Dialog } from '@/components/ui/modal';
import { Popover } from '@/components/ui/popover';
import { api, errorMessage } from '@/lib/api-client';

export interface OrgOption {
  id: string;
  name: string;
  role: string;
}

/** Shows the active organization and lets a member switch or create another (POST /me/active-org, /orgs). */
export function OrgSwitcher({
  active,
  orgs,
  interactive = true,
  triggerClassName = 'max-w-56',
}: {
  active: OrgOption | null;
  orgs: OrgOption[];
  /** False in the design showcase, where there is no session to switch. */
  interactive?: boolean;
  triggerClassName?: string;
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function switchTo(orgId: string, close: () => void) {
    if (!interactive) return close();
    setError(null);
    try {
      await api.post('/api/v1/me/active-org', { orgId });
      close();
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <>
      <Popover
        label="switch organization"
        triggerClassName={triggerClassName}
        trigger={
          <span className="flex items-center gap-2 truncate">
            <span
              aria-hidden="true"
              className="flex size-6 shrink-0 items-center justify-center rounded-input bg-brand-100 text-caption font-semibold text-brand-700"
            >
              {(active?.name ?? '?').slice(0, 1).toUpperCase()}
            </span>
            <span className="truncate">{active?.name ?? 'No organization'}</span>
          </span>
        }
      >
        {(close) => (
          <div className="space-y-1">
            <p className="t-caption px-2 py-1 text-text-muted">Organizations</p>
            <ul className="space-y-0.5">
              {orgs.map((org) => {
                const current = org.id === active?.id;
                return (
                  <li key={org.id}>
                    <button
                      type="button"
                      aria-current={current ? 'true' : undefined}
                      onClick={() => void switchTo(org.id, close)}
                      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-input px-3 py-2 text-left text-body hover:bg-surface-2"
                    >
                      <span className="truncate font-medium">{org.name}</span>
                      <span className="shrink-0 text-caption text-text-muted">
                        {current ? 'Current' : org.role.toLowerCase()}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {error ? (
              <p role="alert" className="px-2 py-1 text-caption text-danger-600">
                {error}
              </p>
            ) : null}
            <div className="border-t border-border pt-1">
              <button
                type="button"
                onClick={() => {
                  close();
                  setCreating(true);
                }}
                className="min-h-11 w-full rounded-input px-3 py-2 text-left text-body font-medium text-brand-600 hover:bg-surface-2"
              >
                Create organization
              </button>
            </div>
          </div>
        )}
      </Popover>
      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title="Create organization"
        description="A separate workspace with its own payments and recipients."
      >
        {interactive ? (
          <CreateOrgForm />
        ) : (
          <p className="text-body text-text-muted">Not available in the design showcase.</p>
        )}
      </Dialog>
    </>
  );
}
