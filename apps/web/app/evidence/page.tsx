import { addressUrl, txUrl } from '@tidewire/chain';
import { QIE_MAINNET_CHAIN_ID } from '@tidewire/config/chains';
import type { Metadata } from 'next';
import Link from 'next/link';
import { formatBps } from '@/components/app/fee-breakdown';
import { PageShell } from '@/components/marketing/page-shell';
import { MAINNET_QUSDC, MAINNET_ROUTER } from '@/lib/brand';
import {
  DEPLOYMENT,
  EVIDENCE_DATE,
  LIVE_TESTS,
  NOT_COVERED,
  SETUP_TXS,
  shortHash,
} from '@/lib/evidence';
import type { EvidenceTx } from '@/lib/evidence';

export const metadata: Metadata = {
  title: 'Evidence log',
  description:
    'The router contract, its deployment and the first real payments on QIE Mainnet, with links to check each one on the QIE explorer.',
};

function TxLink({ tx }: { tx: EvidenceTx }) {
  const href = txUrl(QIE_MAINNET_CHAIN_ID, tx.hash);
  if (!href) return <span className="tw-mono">{tx.hash}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" title={tx.hash} className="tw-mono">
      {shortHash(tx.hash)}
      {/* The visible text stays at the start of the accessible name (WCAG 2.5.3). */}
      <span className="sr-only"> (transaction ID, opens the QIE explorer in a new tab)</span>
    </a>
  );
}

function TxRows({ txs }: { txs: readonly EvidenceTx[] }) {
  return (
    <dl className="tw-rows tw-wide">
      {txs.map((tx) => (
        <div key={tx.hash}>
          <dt>{tx.step}</dt>
          <dd>
            <TxLink tx={tx} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default function EvidencePage() {
  const routerUrl = addressUrl(QIE_MAINNET_CHAIN_ID, MAINNET_ROUTER);
  const tokenUrl = addressUrl(QIE_MAINNET_CHAIN_ID, MAINNET_QUSDC);
  return (
    <PageShell
      eyebrow="Evidence log"
      title="What has actually happened on QIE Mainnet."
      intro={`The router contract and the first real payments, recorded on ${EVIDENCE_DATE}. Every transaction below is a link to the QIE explorer, so you do not have to take our word for any of it.`}
    >
      <h2 id="router">The router</h2>
      <dl className="tw-rows tw-wide">
        <div>
          <dt>Contract</dt>
          <dd>
            {routerUrl ? (
              <a
                href={`${routerUrl}#code`}
                target="_blank"
                rel="noreferrer noopener"
                className="tw-mono"
              >
                {MAINNET_ROUTER}
              </a>
            ) : (
              <span className="tw-mono">{MAINNET_ROUTER}</span>
            )}
            <p className="mt-1 text-[15px] text-text-muted">
              Deployed in block {DEPLOYMENT.block}. The source code is verified on the explorer.
            </p>
          </dd>
        </div>
        <div>
          <dt>Settlement token</dt>
          <dd>
            {tokenUrl ? (
              <a href={tokenUrl} target="_blank" rel="noreferrer noopener" className="tw-mono">
                {MAINNET_QUSDC}
              </a>
            ) : (
              <span className="tw-mono">{MAINNET_QUSDC}</span>
            )}
            <p className="mt-1 text-[15px] text-text-muted">
              QUSDC, 6 decimals, allowed on the router.
            </p>
          </dd>
        </div>
        <div>
          <dt>Fees set</dt>
          <dd>
            {formatBps(DEPLOYMENT.collectionBps)} on invoices and links,{' '}
            {formatBps(DEPLOYMENT.payoutBps)} on payouts.
          </dd>
        </div>
        <div>
          <dt>Owner</dt>
          <dd>A wallet that is not the deployer. The two-step ownership transfer was completed.</dd>
        </div>
        <div>
          <dt>Source commit</dt>
          <dd>
            <span className="tw-mono">{DEPLOYMENT.sourceCommit}</span>
          </dd>
        </div>
      </dl>

      <h2 id="setup">Deployment transactions</h2>
      <TxRows txs={SETUP_TXS} />

      <h2 id="payments">The two live payments</h2>
      <p>
        Both were signed in a wallet by a person, with small real amounts. After each one the router
        held nothing, and the payer’s allowance to it was back to zero.
      </p>
      {LIVE_TESTS.map((test) => (
        <section key={test.title} className="tw-wide" aria-label={test.title}>
          <h3>{test.title}</h3>
          <p className="mt-3 max-w-[65ch]">{test.summary}</p>
          <div className="mt-4">
            <TxRows txs={test.txs} />
          </div>
          <dl className="tw-rows mt-4">
            {test.moved.map((row) => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}

      <h2 id="verify">How to verify this yourself</h2>
      <ol>
        <li>
          Open the router contract above on the QIE explorer. The Contract tab shows the source code
          and says it is verified, so the code on the chain is the code you can read.
        </li>
        <li>
          Open a payment’s transaction (the one marked “Pay … through the router”). Under the token
          transfers you should see the amount going to the merchant and the fee going to the fee
          recipient, both in the same transaction.
        </li>
        <li>
          Check the fee yourself: the amount times the fee in basis points, divided by 10,000,
          rounded down. For 0.10 QUSDC at 50 basis points that is 0.0005.
        </li>
        <li>
          Open the router’s address and look at its QUSDC balance. It should be zero: the router
          passes money straight through and keeps none.
        </li>
        <li>
          Each transaction page also shows its status and the block it was included in, so you can
          see it was a real, finished transaction and when it happened.
        </li>
      </ol>

      <h2 id="not-covered">What this does not cover</h2>
      <div className="tw-note">
        <strong>Not tested on mainnet yet</strong>
        <ul className="mt-2">
          {NOT_COVERED.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      <p>
        These are two small payments, not a security audit. See the{' '}
        <Link href="/security">Security page</Link> for what the contract allows and what has not
        been reviewed.
      </p>
    </PageShell>
  );
}
