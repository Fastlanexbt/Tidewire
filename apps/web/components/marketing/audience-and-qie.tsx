import { addressUrl, findDeployment } from '@tidewire/chain';
import { QIE_MAINNET_CHAIN_ID } from '@tidewire/config/chains';
import { ExternalButtonLink } from '@/components/ui/button-link';
import { repoHref } from '@/lib/footer-config';
import { QIE_WALLET_URL } from '@/lib/wallet/connectors';
import { Icon, IconTile, Section } from './landing-ui';
import type { IconName, TileTone } from './landing-ui';
import { Reveal } from './reveal';

/** "Built for" (who the Business account serves) and "Built on QIE" (the QIE parts it uses, and the live proof). */

const AUDIENCES: { tone: TileTone; icon: IconName; title: string; points: string[] }[] = [
  {
    tone: 'green',
    icon: 'code',
    title: 'Freelancers and agencies',
    points: [
      'Invoice clients in any country',
      'Share a payment link or QR code',
      'A receipt for every payment',
    ],
  },
  {
    tone: 'amber',
    icon: 'users',
    title: 'Remote teams and DAOs',
    points: [
      'Pay up to 200 people from one CSV',
      'One transaction and one report',
      'Recipients saved for next time',
    ],
  },
  {
    tone: 'sage',
    icon: 'store',
    title: 'Small businesses selling globally',
    points: [
      'Payment links for a fixed amount',
      'Customers pay in QUSDC, or swap from QIE at checkout',
      'Collected, paid out and fees at a glance',
    ],
  },
];

export function BuiltFor() {
  return (
    <Section
      id="built-for"
      eyebrow="Business account"
      title="Built for people who work across borders."
    >
      <ul className="grid gap-5 md:grid-cols-3">
        {AUDIENCES.map((audience, index) => (
          <li key={audience.title}>
            <Reveal delay={index * 100} className="h-full">
              <div className="tw-card tw-lift h-full">
                <IconTile tone={audience.tone} icon={audience.icon} />
                <h3 className="mt-6 text-[20px] font-semibold leading-7 tracking-tight text-text">
                  {audience.title}
                </h3>
                <ul className="mt-4 space-y-3">
                  {audience.points.map((point) => (
                    <li key={point} className="flex gap-3 text-body-lg text-text-muted">
                      <Icon name="check" className="mt-1 size-5 shrink-0 text-brand-600" />
                      {point}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/**
 * The three QIE parts Tidewire really uses today. The QIE Oracle is NOT listed (its feed is stale and the network-fee estimate uses
 * the QIEDEX price), and QIE ID is only a roadmap line below, never a card (no resolver exists yet).
 */
const QIE_PARTS = [
  {
    name: 'QIE Wallet',
    body: 'Connect QIE Wallet or any EVM wallet, or create a wallet in your browser.',
  },
  {
    name: 'QUSDC',
    body: 'Every invoice, link and payout settles in QUSDC, QIE’s digital dollar.',
  },
  {
    name: 'QIEDEX',
    body: 'A payer holding QIE can swap to dollars at checkout on invoices and payment links.',
  },
];

export function BuiltOnQie() {
  // Never throws: without a recorded mainnet deployment the proof simply has no contract line.
  const router = findDeployment(QIE_MAINNET_CHAIN_ID)?.router;
  const contractUrl = router ? addressUrl(QIE_MAINNET_CHAIN_ID, router) : null;
  const repo = repoHref();
  return (
    <Section
      id="built-on-qie"
      tone="dark"
      eyebrow="Built on QIE"
      title="A payments app, live on QIE Mainnet."
      intro="Tidewire is an app built on QIE. Payments settle in a few seconds, and the fees stay small."
    >
      <ul className="grid gap-4 md:grid-cols-3">
        {QIE_PARTS.map((part, index) => (
          <li key={part.name}>
            <Reveal delay={index * 90} className="h-full">
              <div className="tw-card-dark h-full">
                <h3 className="text-[20px] font-semibold tracking-tight text-text-inverse">
                  {part.name}
                </h3>
                <p className="mt-2 text-body-lg text-brand-100">{part.body}</p>
              </div>
            </Reveal>
          </li>
        ))}
      </ul>

      {/* The live proof: the real router contract on the explorer, and the source. */}
      <Reveal delay={150} className="mt-4">
        <div className="tw-card-dark" data-testid="live-proof">
          <p className="t-eyebrow text-brand-200">Live proof</p>
          <h3 className="mt-3 text-[20px] font-semibold tracking-tight text-text-inverse">
            Live on QIE Mainnet
          </h3>
          <dl className="mt-4 space-y-4 text-body-lg text-brand-100">
            {router ? (
              <div>
                <dt className="text-body text-brand-200">Payment router contract</dt>
                <dd className="mt-1 break-all font-mono text-body text-text-inverse">
                  {contractUrl ? (
                    <a
                      href={`${contractUrl}#code`}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="underline underline-offset-4 hover:text-brand-100"
                    >
                      {router}
                    </a>
                  ) : (
                    router
                  )}
                </dd>
                <dd className="mt-1 text-body text-brand-200">
                  Verified on the QIE explorer: read the code that moves the money.
                </dd>
              </div>
            ) : null}
            {repo ? (
              <div>
                <dt className="text-body text-brand-200">Source code</dt>
                <dd className="mt-1">
                  <a
                    href={repo}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="text-text-inverse underline underline-offset-4 hover:text-brand-100"
                  >
                    Open source on GitHub
                  </a>
                </dd>
              </div>
            ) : null}
          </dl>
        </div>
      </Reveal>

      <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-4">
        <ExternalButtonLink href={QIE_WALLET_URL} variant="white" size="lg">
          Get QIE Wallet
        </ExternalButtonLink>
        {/* Roadmap, not a feature: nothing here resolves a QIE ID today. */}
        <p className="text-caption text-brand-200">
          Coming soon: QIE ID names, once QIE publishes a resolver.
        </p>
      </div>
    </Section>
  );
}
