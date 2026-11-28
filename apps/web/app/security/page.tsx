import { addressUrl } from '@tidewire/chain';
import { QIE_MAINNET_CHAIN_ID } from '@tidewire/config/chains';
import type { Metadata } from 'next';
import Link from 'next/link';
import { formatBps } from '@/components/app/fee-breakdown';
import { PageShell } from '@/components/marketing/page-shell';
import { MAINNET_ROUTER, SUPPORT_EMAIL } from '@/lib/brand';
import { PUBLISHED_FEES } from '@/lib/fees';

export const metadata: Metadata = {
  title: 'Security',
  description:
    'What Tidewire can and cannot do with your money, what the payment contract allows its owner to do, and how to report a problem.',
};

export default function SecurityPage() {
  const routerUrl = addressUrl(QIE_MAINNET_CHAIN_ID, MAINNET_ROUTER);
  const email = SUPPORT_EMAIL.trim();
  return (
    <PageShell
      eyebrow="Security"
      title="What can and can’t happen to your money."
      intro="Plain answers about who can touch your funds, what the payment contract lets its owner do, and what has not been checked yet."
    >
      <h2 id="non-custodial">Tidewire is non-custodial</h2>
      <p>
        Payments go from the payer’s wallet to the merchant’s wallet through the router contract.
        The router forwards the money and the fee in the same transaction and keeps no balance
        between transactions. Tidewire never holds your funds, never has your private keys or seed
        phrase, and will never ask you for them.
      </p>

      <h2 id="server">What Tidewire’s servers can and cannot do</h2>
      <h3>They can</h3>
      <ul>
        <li>Create invoices, payment links and payment requests, and keep your records.</li>
        <li>Read QIE to see which payments have settled, and mark them complete once confirmed.</li>
      </ul>
      <h3>They cannot</h3>
      <ul>
        <li>
          Move your money, or sign anything for you. Every payment is signed in your own wallet.
        </li>
        <li>
          Mark a payment complete because a browser said so. Only the chain watcher can, after 3
          confirmations.
        </li>
        <li>Change what the router contract does.</li>
      </ul>

      <h2 id="before-signing">Checked before you sign</h2>
      <p>
        The checkout page shows the token address, the amount, the network and the recipient before
        your wallet is asked to sign, and compares them with what the server prepared. A wallet on
        the wrong network is stopped with a prompt to switch. A merchant cannot pay their own
        invoice from the wallet that receives it.
      </p>

      <h2 id="contract">What the contract enforces</h2>
      <ul>
        <li>
          <strong>A fee cap.</strong> The fee can never be set above{' '}
          {formatBps(PUBLISHED_FEES.capBps)}. The limit is a constant in the code, so even the owner
          cannot raise it. Today the fee is {formatBps(PUBLISHED_FEES.collectionBps)} on invoices
          and links and {formatBps(PUBLISHED_FEES.payoutBps)} on payouts.
        </li>
        <li>
          <strong>Approved tokens only.</strong> Only tokens the owner has allowed can be settled.
          QUSDC is the one allowed token.
        </li>
        <li>
          <strong>No double settlement.</strong> The same payment cannot be settled twice: a second
          attempt is rejected.
        </li>
        <li>
          <strong>All or nothing.</strong> A batch payout of up to 200 recipients either pays every
          line or none of them.
        </li>
        <li>
          <strong>Guards.</strong> The contract uses the OpenZeppelin libraries for ownership,
          pausing and re-entrancy protection, and it cannot be upgraded after deployment.
        </li>
      </ul>

      <h2 id="owner">What the owner can and cannot do</h2>
      <p>
        The router has one owner, a wallet that is different from the one that deployed it. The
        owner can:
      </p>
      <ul>
        <li>Pause and unpause new payments.</li>
        <li>Allow or remove a settlement token.</li>
        <li>
          Change the fees (never above {formatBps(PUBLISHED_FEES.capBps)}) and the wallet that
          receives them.
        </li>
        <li>
          Recover tokens that someone sent to the router by mistake. The router keeps no money of
          its own, so there is nothing else in it to recover.
        </li>
      </ul>
      <p>
        The owner cannot change the amount of a payment, redirect a payment to another merchant, or
        upgrade the contract. Every one of these actions is a public transaction on QIE.
      </p>

      <h2 id="website">How the website is protected</h2>
      <ul>
        <li>
          Sessions are checked against the database on every request, so signing out ends a session
          immediately.
        </li>
        <li>
          Requests that try to change data from another website are rejected, and a strict content
          security policy blocks injected scripts.
        </li>
        <li>Passwords must be at least 10 characters and not on a list of common passwords.</li>
        <li>
          An automated check on every build fails if a server secret ends up in the code that is
          sent to your browser. Secrets, session tokens and signatures are never written to logs.
        </li>
      </ul>

      <h2 id="reviewed">What has and has not been checked</h2>
      <ul>
        <li>
          The router’s source code is public and verified on the QIE explorer
          {routerUrl ? (
            <>
              {' '}
              (
              <a href={`${routerUrl}#code`} target="_blank" rel="noreferrer noopener">
                see it
              </a>
              )
            </>
          ) : null}
          . Its automated tests must cover every line and every branch of the contract.
        </li>
        <li>
          The first real payments are listed in the <Link href="/evidence">Evidence log</Link>.
        </li>
      </ul>
      <div className="tw-note">
        <strong>Not yet done</strong>
        The contract has not had an independent security audit. Treat Tidewire as new software and
        start with small amounts.
      </div>

      <h2 id="report">Report a problem</h2>
      <p>
        If you find a security problem, or a payment looks wrong, please tell us. It helps to
        include what you did, the address of the page, the Transaction ID if there is one, and a
        screenshot.
      </p>
      <p>
        <strong>Never send your seed phrase, private key or password.</strong> We never need them.
      </p>
      {email ? (
        <p>
          Write to <a href={`mailto:${email}`}>{email}</a>.
        </p>
      ) : (
        <div className="tw-note">
          <strong>Contact address coming soon</strong>
          The address for reports will be published on this page soon.
        </div>
      )}
    </PageShell>
  );
}
