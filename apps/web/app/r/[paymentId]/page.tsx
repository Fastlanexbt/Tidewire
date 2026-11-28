import { getReceipt } from '@tidewire/core';
import { txUrl } from '@tidewire/chain/explorer';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CheckoutFrame } from '@/components/checkout/checkout-frame';
import { PrintButton } from '@/components/checkout/print-button';
import { buttonClass } from '@/components/ui/button-styles';
import { CopyButton } from '@/components/ui/copy-button';
import { toReceiptView } from '@/lib/api/commerce-views';
import { formatDateTimeUtc, shortAddress } from '@/lib/format';
import { RECEIPT } from '@/lib/paper-layout';
import { orNotFound, publicPage } from '@/lib/server/public-checkout';

export const metadata: Metadata = { title: 'Receipt', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

function Row({
  label,
  children,
  strong,
}: {
  label: string;
  children: ReactNode;
  strong?: boolean;
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 py-2 ${strong ? 'font-semibold' : ''}`}
    >
      <dt className={strong ? '' : 'text-text-muted'}>{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

/**
 * /r/{paymentId}: the receipt, only for a COMPLETED payment (anything else is a 404). The payment id is its address.
 * The "Verified on QIE" stamp links to the transaction on the QIE explorer, which is where anyone can check it.
 */
export default async function ReceiptPage({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  const { deps } = await publicPage();
  const receipt = toReceiptView(await orNotFound(() => getReceipt(deps.db, paymentId)));
  const incoming = receipt.direction === 'IN';
  const explorer = txUrl(receipt.chainId, receipt.txHash);
  const payer = incoming
    ? (receipt.counterparty ??
      (receipt.payerAddress ? shortAddress(receipt.payerAddress) : 'The payer'))
    : receipt.organizationName;
  const payee = incoming ? receipt.organizationName : (receipt.counterparty ?? 'The recipient');

  return (
    <CheckoutFrame organizationName={receipt.organizationName}>
      <article
        aria-labelledby="receipt-title"
        className="tw-print-sheet rounded-card border border-border bg-surface p-5 text-body-lg text-text shadow-soft sm:p-8"
      >
        <header className="flex items-start justify-between gap-4">
          <h1 id="receipt-title" className="text-[26px] font-semibold leading-8 tracking-[-0.03em]">
            {RECEIPT.title}
          </h1>
          {explorer ? (
            <a
              href={explorer}
              target="_blank"
              rel="noreferrer noopener"
              className="rounded-full border border-brand-600 px-3 py-1 text-caption font-semibold text-brand-600 underline-offset-4 hover:underline"
            >
              ✓ {RECEIPT.verified}
            </a>
          ) : (
            <span className="rounded-full border border-brand-600 px-3 py-1 text-caption font-semibold text-brand-600">
              ✓ {RECEIPT.verified}
            </span>
          )}
        </header>

        <dl className="mt-6 divide-y divide-border">
          <Row label={RECEIPT.from}>{payer}</Row>
          <Row label={RECEIPT.to}>{payee}</Row>
          <Row label={RECEIPT.date}>{formatDateTimeUtc(receipt.completedAt)}</Row>
          {receipt.reference ? <Row label={RECEIPT.reference}>{receipt.reference}</Row> : null}
          <Row label={RECEIPT.amount}>
            <span className="t-amount">{receipt.amount.display} USD</span>
          </Row>
          <Row label={RECEIPT.fee}>
            <span className="t-amount">{receipt.fee.display} USD</span>
          </Row>
          <Row strong label={incoming ? RECEIPT.net : 'Total paid'}>
            <span className="t-amount">{receipt.net.display} USD</span>
          </Row>
        </dl>

        <section aria-labelledby="txid" className="mt-6">
          <h2 id="txid" className="t-eyebrow text-text-muted">
            {RECEIPT.txId}
          </h2>
          <p className="mt-1 flex items-start gap-1 break-all font-mono text-caption">
            {receipt.txHash}
            <CopyButton value={receipt.txHash} label="Transaction ID" />
          </p>
          {explorer ? (
            <a
              href={explorer}
              target="_blank"
              rel="noreferrer noopener"
              className="mt-2 inline-block text-body font-medium text-brand-600 underline underline-offset-4"
            >
              View on QIE Explorer
            </a>
          ) : null}
        </section>
      </article>

      <div className="tw-no-print flex flex-wrap justify-center gap-3">
        <a
          href={`/api/v1/public/receipts/${receipt.paymentId}/pdf`}
          className={buttonClass({ size: 'md' })}
        >
          Download PDF
        </a>
        <PrintButton />
      </div>
    </CheckoutFrame>
  );
}
