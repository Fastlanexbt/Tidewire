import { txUrl } from '@tidewire/chain/explorer';
import { CopyButton } from '@/components/ui/copy-button';

/**
 * TxLink (DESIGN_SYSTEM §3): "View on QIE Explorer", the shortened Transaction ID (0x1234…abcd) and a copy button.
 * On the local chain there is no explorer, so only the ID and the copy button show. The full hash is the copied
 * value and the link's destination; the short form is for reading.
 */
export function shortHash(hash: string): string {
  return hash.length > 14 ? `${hash.slice(0, 6)}…${hash.slice(-4)}` : hash;
}

// Referenced as a literal so Next inlines it for the browser; the app only supports 31337 and 1990 (see
// lib/wallet/app-chain.ts, which validates the same value).
const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 31337);

export function TxLink({ hash }: { hash: string }) {
  const url = txUrl(CHAIN_ID, hash);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-body">
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer noopener"
          className="font-medium text-brand-600 underline underline-offset-4 hover:text-brand-700"
        >
          View on QIE Explorer
        </a>
      ) : null}
      <span className="inline-flex items-center gap-1">
        <span className="sr-only">Transaction ID </span>
        <span className="font-mono text-caption text-text-muted" title={hash}>
          {shortHash(hash)}
        </span>
        <CopyButton value={hash} label="Transaction ID" />
      </span>
    </span>
  );
}
