import { addressUrl, findDeployment } from '@tidewire/chain';
import { QIE_MAINNET_CHAIN_ID } from '@tidewire/config/chains';
import { ButtonLink, ExternalButtonLink } from '@/components/ui/button-link';
import { Section } from './landing-ui';
import { Reveal } from './reveal';

/** The FAQ (native <details>, a + that turns into an x) and the two closing cards. */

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
    a: 'You sign up with your email. To send or receive money you connect a wallet: QIE Wallet or any EVM wallet, or you can create one in your browser. A wallet made in your browser keeps its keys on your device.',
  },
  {
    q: 'How do I know a payment has arrived?',
    a: 'Tidewire marks a payment complete only after QIE confirms it. Every receipt links to that confirmation, so anyone can check it.',
  },
  {
    q: 'Which networks are supported?',
    a: 'Tidewire runs only on QIE Mainnet with real QUSDC. There is no testnet and no simulated demo.',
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
    <Section id="faq" eyebrow="Questions" title="Good questions." narrow>
      <div className="space-y-3">
        {FAQ.map((item, index) => (
          <Reveal key={item.q} delay={Math.min(index, 4) * 60}>
            <details className="tw-faq rounded-card-lg border border-border bg-surface shadow-soft">
              <summary className="flex cursor-pointer items-center justify-between gap-4 rounded-card-lg px-6 py-5 text-[18px] font-semibold leading-6 tracking-tight text-text">
                {item.q}
                <span aria-hidden="true" className="tw-faq-plus" />
              </summary>
              <p className="px-6 pb-6 text-body-lg text-text-muted">{item.a}</p>
            </details>
          </Reveal>
        ))}
      </div>
    </Section>
  );
}

/** Two cards side by side: open the app, and read how it is built (the verified router contract on the QIE explorer). */
export function ClosingCards() {
  // Never throws: without a recorded mainnet deployment the card simply has no button.
  const router = findDeployment(QIE_MAINNET_CHAIN_ID)?.router;
  const contractUrl = router ? addressUrl(QIE_MAINNET_CHAIN_ID, router) : null;
  return (
    <section aria-labelledby="closing-title" className="mx-auto max-w-content px-4 pb-24 lg:px-8">
      <h2 id="closing-title" className="sr-only">
        Get started
      </h2>
      <div className="grid gap-5 md:grid-cols-2">
        <Reveal className="tw-card tw-lift flex h-full flex-col">
          <p className="t-eyebrow text-text-muted">Start</p>
          <h3 className="t-section mt-4 text-[clamp(30px,3.4vw,40px)] text-text">Open the app</h3>
          <p className="mt-3 text-body-lg text-text-muted">
            Sign up with your email, connect a wallet and send your first invoice or payment.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/register" variant="dark" size="lg">
              Get started
            </ButtonLink>
            <ButtonLink href="/login" variant="secondary" size="lg">
              Sign in
            </ButtonLink>
          </div>
        </Reveal>
        <Reveal delay={110} className="tw-card tw-lift flex h-full flex-col">
          <p className="t-eyebrow text-text-muted">Under the hood</p>
          <h3 className="t-section mt-4 text-[clamp(30px,3.4vw,40px)] text-text">
            Read how it’s built
          </h3>
          <p className="mt-3 text-body-lg text-text-muted">
            The payment router’s source code is public and verified on the QIE explorer, so anyone
            can check what it does with your money.
          </p>
          <div className="mt-8">
            {contractUrl ? (
              <ExternalButtonLink href={`${contractUrl}#code`} variant="secondary" size="lg">
                Read the verified contract
              </ExternalButtonLink>
            ) : null}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
