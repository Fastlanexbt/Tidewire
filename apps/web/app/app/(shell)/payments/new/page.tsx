import { listRecipients } from '@tidewire/core';
import type { Metadata } from 'next';
import { SendPayment } from '@/components/payments/send-payment';
import { ErrorState } from '@/components/ui/empty-state';
import { toRecipientView } from '@/lib/api';
import { requireUser, walletsFor } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'Send payment' };
export const dynamic = 'force-dynamic';

export default async function NewPaymentPage({
  searchParams,
}: {
  searchParams: Promise<{ recipient?: string }>;
}) {
  const [{ recipient }, signedIn] = await Promise.all([searchParams, requireUser()]);
  if (!signedIn.ctx) {
    return <ErrorState title="No organization" description="Create an organization first." />;
  }
  const [page, wallets] = await Promise.all([
    listRecipients(signedIn.ctx, { status: 'active', limit: 100 }),
    walletsFor(signedIn),
  ]);
  return (
    <SendPayment
      recipients={page.data.map(toRecipientView)}
      linkedWallets={wallets.filter((w) => w.verified).map((w) => w.address)}
      initialRecipientId={recipient}
    />
  );
}
