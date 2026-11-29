'use client';

import { InfoRow, RowList } from '@/components/app/list-rows';
import { QrCode } from '@/components/commerce/qr-code';
import { CopyButton } from '@/components/ui/copy-button';
import { Button } from '@/components/ui/primitives';
import { shareText } from './share-text';
import { useShare } from './use-share';

/**
 * Deposit: your @handle and wallet address, each with a copy button, and a large QR code of the address. Rows, not cards. Share
 * sends the text "Pay @handle on Tidewire. Send QUSDC on QIE Mainnet to 0x…" through the share sheet, or copies it.
 */
export function DepositView({
  handle,
  address,
  tokenSymbol,
}: {
  handle: string | null;
  address: string;
  tokenSymbol: string;
}) {
  const share = useShare();
  return (
    <div className="space-y-6">
      <div className="flex flex-col items-center gap-3">
        <QrCode value={address} label="QR code of your wallet address" size={224} />
        <p className="text-caption text-text-muted">Scan to get the wallet address.</p>
      </div>

      <RowList label="Your details">
        {handle ? (
          <li className="flex min-h-14 items-center justify-between gap-3 py-2">
            <span className="min-w-0">
              <span className="block text-caption text-text-muted">Handle</span>
              <span className="block break-words font-medium text-text">@{handle}</span>
            </span>
            <CopyButton value={`@${handle}`} label="@handle" touch />
          </li>
        ) : null}
        <li className="flex min-h-14 items-center justify-between gap-3 py-2">
          <span className="min-w-0">
            <span className="block text-caption text-text-muted">Wallet address</span>
            <span className="block break-all font-mono text-caption text-text" title={address}>
              {address}
            </span>
          </span>
          <CopyButton value={address} label="wallet address" touch />
        </li>
        <InfoRow label="Network">QIE Mainnet</InfoRow>
      </RowList>

      <p className="text-caption text-text-muted">
        Only send {tokenSymbol} and QIE on QIE Mainnet to this address.
      </p>

      <Button
        size="lg"
        onClick={() => void share(shareText({ handle, address, tokenSymbol, request: null }))}
      >
        Share
      </Button>
    </div>
  );
}
