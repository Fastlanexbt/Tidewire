import { listPayments } from '@tidewire/core';
import type { Metadata } from 'next';
import { PaymentsView } from '@/components/payments/payments-view';
import { ErrorState } from '@/components/ui/empty-state';
import { toPaymentView } from '@/lib/api';
import { requireUser } from '@/lib/server/require-session';

export const metadata: Metadata = { title: 'Payments' };
export const dynamic = 'force-dynamic';

export default async function PaymentsPage() {
  const { ctx } = await requireUser();
  if (!ctx)
    return <ErrorState title="No organization" description="Create an organization first." />;
  const page = await listPayments(ctx, { limit: 25 });
  return (
    <PaymentsView initial={{ data: page.data.map(toPaymentView), nextCursor: page.nextCursor }} />
  );
}
