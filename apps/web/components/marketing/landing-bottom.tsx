import { ButtonLink, ExternalButtonLink } from '@/components/ui/button-link';
import { formatBps } from '@/components/app/fee-breakdown';
import { PUBLISHED_FEES } from '@/lib/fees';
import { QIE_WALLET_URL } from '@/lib/wallet/connectors';

/** Landing: fee transparency, "Built on QIE", FAQ and the closing call to action. */

export function FeeStrip() {
  return (
    <section id="fees" aria-labelledby="fees-title" className="border-y border-border bg-brand-50">
      <div className="mx-auto max-w-content px-4 py-12 lg:px-8">
        <h2 id="fees-title" className="text-h1 font-semibold text-text">
          Fees you can read in one line
        </h2>
        <dl className="mt-6 grid gap-6 sm:grid-cols-3">
          <div>
            <dt className="t-caption text-text-muted">Invoices and payment links</dt>
            <dd className="t-amount-lg mt-1 text-text">
              {formatBps(PUBLISHED_FEES.collectionBps)}
            </dd>
            <dd className="mt-1 text-body text-text-muted">Taken from what you receive.</dd>
          </div>
          <div>
            <dt className="t-caption text-text-muted">Payouts you send</dt>
            <dd className="t-amount-lg mt-1 text-text">{formatBps(PUBLISHED_FEES.payoutBps)}</dd>
            <dd className="mt-1 text-body text-text-muted">
              No Tidewire fee on money you pay out.
            </dd>
          </div>
          <div>
            <dt className="t-caption text-text-muted">Most Tidewire can ever charge</dt>
            <dd className="t-amount-lg mt-1 text-text">{formatBps(PUBLISHED_FEES.capBps)}</dd>
            <dd className="mt-1 text-body text-text-muted">
              A hard limit written into the contract.
            </dd>
          </div>
        </dl>
        <p className="mt-6 text-body text-text-muted">
          There is also a small network fee, paid in QIE, which we show before you confirm. No
          monthly fee. You always see the fee first.
        </p>
      </div>
    </section>
  );
}

const QIE_PARTS = [
  {
    name: 'QIE Wallet',
    body: 'Sign in with QIE Wallet and approve payments in it. MetaMask works too.',
  },
  {
    name: 'QUSDC',
    body: 'Every invoice, link and payout settles in QUSDC, QIE’s digital dollar.',
  },
  {
    name: 'QIEDEX',
    body: 'A payer who only holds QIE can swap to dollars at checkout, and you still receive exact dollars.',
  },
  {
    name: 'QIE ID',
    body: 'Pay a name instead of a long address. @handles work first; QIE ID names follow once QIE publishes its resolver.',
  },
  {
    name: 'QIE Oracle',
    body: 'A live QIE price turns the network fee into a dollar estimate before you confirm.',
  },
];

export function BuiltOnQie() {
  return (
    <section id="built-on-qie" aria-labelledby="qie-title" className="bg-brand-900">
      <div className="mx-auto max-w-content px-4 py-16 lg:px-8">
        <h2 id="qie-title" className="text-h1 font-semibold text-text-inverse">
          Built on QIE
        </h2>
        <p className="mt-2 max-w-2xl text-body-lg text-brand-100">
          Tidewire settles on QIE Mainnet, where blocks take a few seconds and fees are small.
        </p>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {QIE_PARTS.map((part) => (
            <li key={part.name} className="rounded-lg border border-white/15 bg-white/5 p-6">
              <h3 className="text-h3 font-semibold text-text-inverse">{part.name}</h3>
              <p className="mt-2 text-body text-brand-100">{part.body}</p>
            </li>
          ))}
        </ul>
        <div className="mt-8">
          <ExternalButtonLink href={QIE_WALLET_URL} variant="secondary" size="lg">
            Get QIE Wallet
          </ExternalButtonLink>
        </div>
      </div>
    </section>
  );
}

const FAQ = [
  {
    q: 'Does Tidewire hold my money?',
    a: 'No. Tidewire is non-custodial. Payments move directly between wallets through a smart contract on QIE, and Tidewire never holds your keys or your funds.',
  },
  {
    q: 'What is QUSDC?',
    a: 'QUSDC is QIE’s digital dollar. One QUSDC is meant to be worth one US dollar, and it is what every Tidewire invoice, link and payout is paid in.',
  },
  {
    q: 'Which wallet do I need?',
    a: 'QIE Wallet is the first choice, and MetaMask works too. You connect the wallet you already own; if you do not have one, the app links you to Get QIE Wallet.',
  },
  {
    q: 'How do I know a payment has arrived?',
    a: 'Tidewire marks a payment complete only after QIE confirms it. Every receipt links to that confirmation, so anyone can check it.',
  },
  {
    q: 'Can I cash out to a bank account?',
    a: 'Not yet. Bank transfers, local-currency payouts, bill payments and cards are coming soon and will only go live through licensed partners.',
  },
  {
    q: 'What does it cost?',
    a: 'The published rates are above: a fee on invoices and links, none on payouts, and a small network fee paid in QIE. You see every fee before you confirm.',
  },
];

export function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="mx-auto max-w-3xl px-4 py-16 lg:px-8">
      <h2 id="faq-title" className="text-h1 font-semibold text-text">
        Questions
      </h2>
      <div className="mt-6 divide-y divide-border rounded-lg border border-border bg-surface">
        {FAQ.map((item) => (
          <details key={item.q} className="group px-5 py-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-sm text-body font-semibold text-text">
              {item.q}
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="size-4 shrink-0 text-text-muted transition-transform group-open:rotate-180"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </summary>
            <p className="mt-3 text-body text-text-muted">{item.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function ClosingCta() {
  return (
    <section aria-labelledby="cta-title" className="mx-auto max-w-content px-4 pb-20 lg:px-8">
      <div className="rounded-xl border border-border bg-surface p-8 text-center shadow-sm sm:p-12">
        <h2 id="cta-title" className="text-h1 font-semibold text-text">
          Ready to get paid across borders?
        </h2>
        <p className="mx-auto mt-2 max-w-xl text-body-lg text-text-muted">
          Create an account, connect your wallet and send your first invoice.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <ButtonLink href="/register" size="lg">
            Start free
          </ButtonLink>
          <ButtonLink href="/login" variant="secondary" size="lg">
            Sign in
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}
