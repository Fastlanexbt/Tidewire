import { addressUrl, txUrl } from '@tidewire/chain/explorer';
import { CopyButton } from '@/components/ui/copy-button';
import { shortAddress } from '@/lib/format';

// Referenced as a literal so Next inlines it for the browser (see tx-link.tsx).
const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 31337);

/**
 * A wallet address or transaction hash, shortened, in IBM Plex Mono, with a copy button and a link to the QIE explorer
 * (Blockscout). The FULL value is what is copied and what the link points to; the short form is for reading. On the
 * local chain there is no explorer, so only the text and the copy button show. `full` shows the whole value, for a
 * token address people should compare character by character before they pay.
 */
export function AddressDisplay({
  value,
  kind = 'address',
  label,
  full = false,
}: {
  value: string;
  kind?: 'address' | 'transaction';
  /** What is copied, for screen readers ("Wallet address", "Transaction ID"). */
  label?: string;
  full?: boolean;
}) {
  const href = kind === 'transaction' ? txUrl(CHAIN_ID, value) : addressUrl(CHAIN_ID, value);
  const name = label ?? (kind === 'transaction' ? 'Transaction ID' : 'Wallet address');
  const shortForm =
    kind === 'transaction' ? `${value.slice(0, 6)}…${value.slice(-4)}` : shortAddress(value);
  const text = full ? value : shortForm;
  const wrap = full ? 'break-all' : '';
  return (
    <span
      className={`inline-flex items-center gap-1 ${full ? 'max-w-full items-start text-left' : ''}`}
    >
      <span className="sr-only">{name} </span>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          title={`${value} (opens the QIE explorer)`}
          className={`font-mono text-caption text-text underline decoration-border-strong underline-offset-4 hover:decoration-text ${wrap}`}
        >
          {text}
          <span className="sr-only"> (opens the QIE explorer in a new tab)</span>
        </a>
      ) : (
        <span className={`font-mono text-caption text-text ${wrap}`} title={value}>
          {text}
        </span>
      )}
      <CopyButton value={value} label={name} />
    </span>
  );
}
