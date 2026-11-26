import { listRecipients } from '@tidewire/core';
import type { Metadata } from 'next';
import { RecipientsView } from '@/components/recipients/recipients-view';
import { toRecipientView } from '@/lib/api';
import { requireUser } from '@/lib/server/require-session';
import { ErrorState } from '@/components/ui/empty-state';

export const metadata: Metadata = { title: 'Recipients' };
export const dynamic = 'force-dynamic';

export default async function RecipientsPage() {
  const { ctx } = await requireUser();
  if (!ctx)
    return <ErrorState title="No organization" description="Create an organization first." />;
  const page = await listRecipients(ctx, { status: 'active', limit: 50 });
  return (
    <RecipientsView
      initial={{ data: page.data.map(toRecipientView), nextCursor: page.nextCursor }}
    />
  );
}
