import { txUrl } from '@tidewire/chain/explorer';
import { StatusBadge } from '@/components/app/status-badge';
import type { PaymentStatus } from '@/components/app/status-badge';
import { Badge } from '@/components/ui/badge';
import { CopyButton } from '@/components/ui/copy-button';
import type { HistoryEntryView } from '@/lib/api';
import type { ConfirmProgress } from '@/lib/confirm/describe';
import { failureText, formatDateTimeUtc } from '@/lib/format';
import { counterpartyText, REQUEST_STATUS_LOOK, TYPE_LABEL } from './history-labels';

/**
 * One line of the history list. A phone gets a stacked card (date and amount on top, who and status below); from md up the
 * same cells sit in one row under the column headings. No horizontal scrolling at any width.
 */

export const ROW_COLUMNS =
  'grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 md:grid-cols-[10.5rem_minmax(0,1fr)_9rem_11rem_2.75rem] md:gap-x-4';

const TYPE_STYLE = {
  SENT: {
    tone: 'bg-danger-50 text-danger-600',
    path: 'M12 19V5M5 12l7-7 7 7', // arrow up
  },
  RECEIVED: {
    tone: 'bg-success-50 text-success-600',
    path: 'M12 5v14M19 12l-7 7-7-7', // arrow down
  },
  REQUEST: {
    tone: 'bg-info-50 text-info-600',
    path: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1', // link
  },
} as const;

function TypeIcon({ type }: { type: HistoryEntryView['type'] }) {
  const style = TYPE_STYLE[type];
  return (
    <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${style.tone}`}>
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={style.path} />
      </svg>
      <span className="sr-only">{TYPE_LABEL[type]}</span>
    </span>
  );
}

function ExplorerLink({ entry }: { entry: HistoryEntryView }) {
  const url = entry.txHash ? txUrl(entry.chainId, entry.txHash) : null;
  if (!url) return <span aria-hidden="true" className="hidden md:block" />;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      aria-label={`View Transaction ID ${entry.txHash?.slice(0, 10)}… on QIE Explorer`}
      title="View on QIE Explorer"
      className="inline-flex size-11 items-center justify-center rounded-full text-text-muted hover:bg-surface-2 hover:text-brand-700"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M14 4h6v6M20 4l-9 9M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
      </svg>
    </a>
  );
}

/** One line of text (truncated in the middle of the row's space); a line that is a wallet address is drawn in the address font with a copy button. */
function Line({
  text,
  className,
  address,
}: {
  text: string;
  className: string;
  address: string | null;
}) {
  return (
    <p className={`flex min-w-0 items-center gap-1 ${className}`}>
      <span className={`truncate ${address ? 'font-mono' : ''}`} title={address ?? undefined}>
        {text}
      </span>
      {address ? <CopyButton value={address} label="wallet address" touch /> : null}
    </p>
  );
}

export function HistoryRow({
  entry,
  progress,
}: {
  entry: HistoryEntryView;
  /** How far the server says the transaction is, while the row is "Confirming on QIE". */
  progress?: ConfirmProgress;
}) {
  const who = counterpartyText(entry);
  const sign = entry.type === 'SENT' ? '−' : entry.type === 'RECEIVED' ? '+' : '';
  const amountTone =
    entry.type === 'SENT'
      ? 'text-danger-600'
      : entry.type === 'RECEIVED'
        ? 'text-success-600'
        : 'text-text';
  const requestLook = entry.type === 'REQUEST' ? REQUEST_STATUS_LOOK[entry.status] : null;
  const failureLine =
    entry.type !== 'REQUEST' && (entry.status === 'FAILED' || entry.status === 'UNDER_REVIEW')
      ? failureText(entry.failureCode, null)
      : null;
  return (
    <li className={`grid ${ROW_COLUMNS} px-4 py-3 md:py-2.5`}>
      <time
        dateTime={entry.at}
        className="col-start-1 row-start-1 text-caption text-text-muted md:text-body"
      >
        {formatDateTimeUtc(entry.at)}
      </time>

      <span
        className={`col-start-2 row-start-1 whitespace-nowrap text-right font-semibold md:col-start-3 md:text-right ${amountTone}`}
      >
        {sign}
        {entry.amount.display} {entry.tokenSymbol}
      </span>

      {/* A phone: the whole width under the date and amount. From md up: the second column of the row. */}
      <div className="col-span-2 row-start-2 flex min-w-0 items-center gap-3 md:col-span-1 md:col-start-2 md:row-start-1">
        <TypeIcon type={entry.type} />
        <div className="min-w-0">
          <Line
            text={who.primary}
            className="font-medium text-text"
            address={who.addressLine === 'primary' ? who.copyAddress : null}
          />
          {who.secondary ? (
            <Line
              text={who.secondary}
              className="text-caption text-text-muted"
              address={who.addressLine === 'secondary' ? who.copyAddress : null}
            />
          ) : null}
        </div>
      </div>

      {/* A phone: status on the left, explorer link on the right. From md up the two children become their own grid columns. */}
      <div className="col-span-2 row-start-3 flex items-center justify-between gap-1 md:contents">
        <span className="md:col-start-4 md:row-start-1">
          {requestLook ? (
            <Badge tone={requestLook.tone} icon={requestLook.icon}>
              {requestLook.label}
            </Badge>
          ) : (
            <span className="inline-flex flex-wrap items-center gap-x-2">
              <StatusBadge status={entry.status as PaymentStatus} />
              {entry.status === 'SETTLING' && progress?.state === 'confirming' ? (
                <span className="text-caption text-text-muted">
                  {progress.confirmations}/{progress.required}
                  <span className="sr-only"> confirmations</span>
                </span>
              ) : null}
            </span>
          )}
          {/* Why it failed, in words, right under the badge (a payment that is Failed or Under review). */}
          {failureLine ? (
            <span className="mt-1 block max-w-[28ch] text-caption text-text-muted">
              {failureLine}
            </span>
          ) : null}
        </span>
        <span className="md:col-start-5 md:row-start-1">
          <ExplorerLink entry={entry} />
        </span>
      </div>
    </li>
  );
}

/** The column headings, from md up only (a phone's cards label themselves). Hidden from screen readers: each row reads in full. */
export function HistoryHeading() {
  return (
    <div
      aria-hidden="true"
      className={`${ROW_COLUMNS} t-caption hidden border-b border-border bg-surface-2 px-4 py-2.5 text-text-muted md:grid`}
    >
      <span>Date and time</span>
      <span>Counterparty</span>
      <span className="text-right">Amount</span>
      <span>Status</span>
      <span />
    </div>
  );
}
