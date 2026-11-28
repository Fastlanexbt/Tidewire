import type { Metadata } from 'next';
import Link from 'next/link';
import { formatBps } from '@/components/app/fee-breakdown';
import { DraftNotice } from '@/components/marketing/draft-notice';
import { PageShell } from '@/components/marketing/page-shell';
import { PUBLISHED_FEES } from '@/lib/fees';

export const metadata: Metadata = {
  title: 'Terms',
  description:
    'The plain-language terms for using Tidewire: what it is, what you are responsible for, fees and risks.',
};

export default function TermsPage() {
  return (
    <PageShell
      eyebrow="Terms"
      title="The terms, in plain language."
      intro="What Tidewire is, what you are responsible for, what it costs and what can go wrong."
    >
      <DraftNotice />

      <h2 id="what">What Tidewire is</h2>
      <p>
        Tidewire is non-custodial software for invoicing and paying people in QUSDC on QIE
        Blockchain. Payments move directly between wallets. Tidewire does not hold funds and is not
        a bank or a provider of banking services.
      </p>

      <h2 id="you">Your responsibilities</h2>
      <ul>
        <li>Give accurate information and keep your sign-in details and your wallet safe.</li>
        <li>
          You sign every payment yourself. Blockchain transactions cannot be reversed, so check the
          recipient, amount and network before you confirm.
        </li>
        <li>Use Tidewire lawfully, and do not misuse or try to break it.</li>
        <li>
          You are responsible for your own taxes and for the rules that apply to you where you live
          and work.
        </li>
      </ul>

      <h2 id="fees">Fees</h2>
      <p>
        Tidewire’s published fees are {formatBps(PUBLISHED_FEES.collectionBps)} on invoices and
        payment links and {formatBps(PUBLISHED_FEES.payoutBps)} on payouts, and the contract never
        allows more than {formatBps(PUBLISHED_FEES.capBps)}. There is also a network fee, paid in
        QIE to the network and not to Tidewire. Every fee is shown before you confirm.
      </p>

      <h2 id="risks">Risks</h2>
      <ul>
        <li>This is new software on a live network with real money. Start with small amounts.</li>
        <li>Smart contracts, wallets and networks can have bugs or outages.</li>
        <li>QUSDC is meant to be worth one US dollar, but a token’s value is not guaranteed.</li>
        <li>No insurance or protection covers your funds.</li>
      </ul>

      <h2 id="not-available">What is not available</h2>
      <p>
        Bank transfers, local-currency payouts, bill payments and cards are not available. Nothing
        on Tidewire promises them.
      </p>

      <h2 id="service">The service</h2>
      <p>
        Tidewire is provided as it is, and it may change, pause or stop. The company that operates
        it and the law that governs these terms will be named here once they are settled.
      </p>

      <h2 id="contact">Contact</h2>
      <p>
        To ask a question or report a problem, see{' '}
        <Link href="/security#report">Report a problem</Link>.
      </p>
    </PageShell>
  );
}
