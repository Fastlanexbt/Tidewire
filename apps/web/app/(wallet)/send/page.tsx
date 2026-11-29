import type { Metadata } from 'next';
import { LinkRow, RowList } from '@/components/app/list-rows';
import { SubPageHeader } from '@/components/app/sub-page-header';

export const metadata: Metadata = { title: 'Send' };

/** /send (Individual): the hub. Two ways to say who gets the money; each opens the same send flow. */
export default function SendHubPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <SubPageHeader title="Send" />
      <RowList label="Send to">
        <LinkRow
          href="/send/handle"
          icon="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.2a3.5 3.5 0 0 1 0 6.6"
          title="Tidewire handle"
          subtitle="Send to a Tidewire user"
        />
        <LinkRow
          href="/send/address"
          icon="M3 7h14a4 4 0 0 1 0 8H3zM3 7v10M17 11h4"
          title="Wallet address"
          subtitle="Send QUSDC to any QIE address"
        />
      </RowList>
    </div>
  );
}
