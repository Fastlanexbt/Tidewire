import { addressUrl } from '@tidewire/chain';
import { QIE_MAINNET_CHAIN_ID } from '@tidewire/config/chains';
import type { Metadata } from 'next';
import Link from 'next/link';
import { formatBps } from '@/components/app/fee-breakdown';
import { PageShell } from '@/components/marketing/page-shell';
import { MAINNET_ROUTER, REPO_URL } from '@/lib/brand';
import { PUBLISHED_FEES } from '@/lib/fees';

export const metadata: Metadata = {
  title: 'How it’s built',
  description:
    'A plain-language tour of how Tidewire is built: what runs where, how a payment is confirmed from QIE, and where to check the contract yourself.',
};

export default function DocsPage() {
  const routerUrl = addressUrl(QIE_MAINNET_CHAIN_ID, MAINNET_ROUTER);
  return (
    <PageShell
      eyebrow="Docs"
      title="How it’s built."
      intro="What runs where, how a payment becomes “complete”, and where you can check each claim yourself. Written in plain language; everything here is how the product works today."
    >
      <h2 id="pieces">The pieces</h2>
      <ul>
        <li>
          <strong>The web app.</strong> The pages you use (invoices, payment links, payouts, the
          dashboard) and the server behind them. It prepares payments but cannot move money.
        </li>
        <li>
          <strong>Your wallet.</strong> QIE Wallet or MetaMask. It holds your keys and signs every
          payment. Tidewire never sees your keys.
        </li>
        <li>
          <strong>The router contract.</strong> A small smart contract on QIE Mainnet that settles
          each payment: it sends the money from the payer to the merchant and the fee to the fee
          recipient in one transaction, and keeps no balance of its own.
        </li>
        <li>
          <strong>The payment sync.</strong> The indexer that reads the router’s events from QIE
          and is the only part that can mark a payment complete. It runs as a short pass on the
          web app’s own servers, so no separate server has to stay on. A pass starts while a
          payment is waiting on its checkout page, in the background when you use the app, once a
          day from a Vercel cron, and every 15 minutes from a GitHub Actions workflow. Each pass
          takes a database lease so only one runs at a time, and carries on from the last block it
          read.
        </li>
        <li>
          <strong>The database.</strong> PostgreSQL holds invoices, links, recipients and a
          double-entry ledger. The database itself rejects an entry whose debits and credits do not
          balance.
        </li>
        <li>
          <strong>QIE services.</strong> QUSDC is the digital dollar every payment is made in.
          QIEDEX lets a payer who only holds QIE swap for the dollars they are short. The QIE price
          oracle turns the network fee into a dollar estimate.
        </li>
      </ul>

      <h2 id="payment-truth">How a payment is confirmed</h2>
      <ol>
        <li>
          The server creates the payment request: the amount, the recipient’s wallet and the token.
          The checkout page takes these only from the server, never from the link you clicked.
        </li>
        <li>
          Before your wallet is asked to sign, the checkout shows the token address, the amount,
          the network and the recipient, and checks them again.
        </li>
        <li>
          In your wallet you approve exactly the amount and call the router. The router moves the
          money and the fee in the same transaction, or does nothing at all.
        </li>
        <li>
          As soon as your wallet returns a Transaction ID, the page says “Confirming on QIE”. That
          report from the browser never marks a payment complete.
        </li>
        <li>
          The payment sync sees the router’s settlement event on QIE, waits for 3 confirmations,
          and only then marks the payment Completed and posts the ledger entries.
        </li>
      </ol>
      <p>
        This is why a receipt can be trusted: it exists only after the network itself has confirmed
        the payment, and it links to that confirmation on the QIE explorer.
      </p>

      <h2 id="money">How money is counted</h2>
      <p>
        Amounts are whole numbers of the token’s smallest unit (QUSDC has 6 decimals), never
        decimals with rounding. The fee is the amount times the fee in basis points, divided by
        10,000, rounded down. The contract and the app use the same formula. The published rates
        are {formatBps(PUBLISHED_FEES.collectionBps)} on invoices and payment links and{' '}
        {formatBps(PUBLISHED_FEES.payoutBps)} on payouts, with a hard cap of{' '}
        {formatBps(PUBLISHED_FEES.capBps)} written into the contract.
      </p>

      <h2 id="pay-with-qie">Paying with QIE</h2>
      <p>
        If a payer holds QIE but not enough QUSDC, checkout offers to swap QIE for exactly the
        missing QUSDC on QIEDEX, shows the quote first, and refuses a swap whose price impact is
        above 3%. After the swap the payment goes through the router like any other, so the
        merchant still receives the exact amount.
      </p>

      <h2 id="contract">The contract</h2>
      <p>
        <code>TidewireRouter</code> is small, is not upgradeable, and its source code is verified on
        the QIE explorer
        {routerUrl ? (
          <>
            {' '}
            (<a href={`${routerUrl}#code`} target="_blank" rel="noreferrer noopener">
              read it there
            </a>
            )
          </>
        ) : null}
        . It supports single payments and batch payouts of up to 200 recipients in one
        transaction, all or nothing.
      </p>
      <p>
        What its owner can and cannot do is written out on the <Link href="/security">Security</Link>{' '}
        page, and the first real payments are listed with links in the{' '}
        <Link href="/evidence">Evidence log</Link>.
      </p>

      <h2 id="not-yet">What is not built yet</h2>
      <div className="tw-note">
        <strong>Coming soon, not available</strong>
        Bank transfers, local-currency payouts, bill payments and cards. No fiat money moves
        through Tidewire today, and none of these will go live except through licensed partners.
      </div>

      <h2 id="source">Source code</h2>
      <p>
        {REPO_URL ? (
          <>
            The application code is public at{' '}
            <a href={REPO_URL} target="_blank" rel="noreferrer noopener">
              the project repository
            </a>
            . The router’s verified source is also on the QIE explorer.
          </>
        ) : (
          <>
            The router’s source code is public and verified on the QIE explorer. A link to the
            application code will be added here when the repository is public.
          </>
        )}
      </p>
    </PageShell>
  );
}
