import type { Metadata } from 'next';
import { LinkRow, RowList } from '@/components/app/list-rows';
import { SubPageHeader } from '@/components/app/sub-page-header';

export const metadata: Metadata = { title: 'Receive' };

/** /receive (Individual): the hub. Deposit (your address and QR) or request an amount (a payment link). */
export default function ReceiveHubPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <SubPageHeader title="Receive" />
      <RowList label="Receive">
        <LinkRow
          href="/receive/deposit"
          icon="M12 4v11M7 11l5 5 5-5M5 20h14"
          title="Deposit"
          subtitle="Receive QUSDC or QIE"
        />
        <LinkRow
          href="/receive/request"
          icon="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"
          title="Request QUSDC"
          subtitle="Share a payment link"
        />
      </RowList>
    </div>
  );
}
