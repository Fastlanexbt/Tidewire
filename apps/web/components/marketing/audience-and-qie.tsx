import { ExternalButtonLink } from '@/components/ui/button-link';
import { QIE_WALLET_URL } from '@/lib/wallet/connectors';
import { Icon, IconTile, Section } from './landing-ui';
import type { IconName, TileTone } from './landing-ui';
import { Reveal } from './reveal';

/** "Built for" (who it serves) and "Built on QIE" (which QIE components it uses). */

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
      'Customers pay in QUSDC, or in QIE',
      'Collected, paid out and fees at a glance',
    ],
  },
];

export function BuiltFor() {
  return (
    <Section id="built-for" eyebrow="Built for" title="People who work across borders.">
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
    <Section
      id="built-on-qie"
      tone="dark"
      eyebrow="Built on QIE"
      title="Settled on QIE Mainnet, where blocks take a few seconds."
      intro="Tidewire uses the QIE ecosystem end to end, and fees stay small."
    >
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
      <div className="mt-10">
        <ExternalButtonLink href={QIE_WALLET_URL} variant="white" size="lg">
          Get QIE Wallet
        </ExternalButtonLink>
      </div>
    </Section>
  );
}
