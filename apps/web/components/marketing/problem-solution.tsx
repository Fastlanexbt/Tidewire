import { IconCard, Section } from './landing-ui';
import type { IconName, TileTone } from './landing-ui';
import { Reveal } from './reveal';

/** "The problem" and "The solution": three cards each, written from the README and docs/HACKATHON_SCOPE.md. */

interface Card {
  tone: TileTone;
  icon: IconName;
  title: string;
  body: string;
}

const PROBLEMS: Card[] = [
  {
    tone: 'amber',
    icon: 'coins',
    title: 'Bank fees and hidden markups',
    body: 'Sending money across borders by bank wire takes a painful share of every payment in fees and hidden exchange-rate markups.',
  },
  {
    tone: 'green',
    icon: 'clock',
    title: 'Days to get paid',
    body: 'A freelancer waits days for a client abroad to pay. A business paying contractors in several countries juggles banks, apps and spreadsheets.',
  },
  {
    tone: 'sage',
    icon: 'eye',
    title: 'No clear proof it arrived',
    body: 'It is hard to see what has been paid and what has not, and hard to show anyone that a payment really landed.',
  },
];

const SOLUTIONS: Card[] = [
  {
    tone: 'green',
    icon: 'globe',
    title: 'Borderless QUSDC payments',
    body: 'Invoices, payment links and payouts settle in QUSDC, QIE’s digital dollar, in seconds on QIE Mainnet.',
  },
  {
    tone: 'amber',
    icon: 'swap',
    title: 'Pay with QIE',
    body: 'A payer who only holds QIE can still settle a dollar invoice: the swap through QIEDEX happens at checkout and you receive the exact amount in QUSDC.',
  },
  {
    tone: 'sage',
    icon: 'shield',
    title: 'Non-custodial by design',
    body: 'Only you can approve a payment. A smart contract moves money wallet to wallet, and the Tidewire server cannot move funds.',
  },
];

function CardGrid({ cards }: { cards: Card[] }) {
  return (
    <ul className="grid gap-5 md:grid-cols-3">
      {cards.map((card, index) => (
        <li key={card.title}>
          <Reveal delay={index * 100} className="h-full">
            <IconCard tone={card.tone} icon={card.icon} title={card.title}>
              {card.body}
            </IconCard>
          </Reveal>
        </li>
      ))}
    </ul>
  );
}

export function Problem() {
  return (
    <Section
      id="problem"
      eyebrow="The problem"
      title="Moving money across borders is still slow, costly and unclear."
    >
      <CardGrid cards={PROBLEMS} />
    </Section>
  );
}

export function Solution() {
  return (
    <Section
      id="solution"
      eyebrow="The solution"
      title="Stablecoin speed, with the simplicity of a normal payments app."
    >
      <CardGrid cards={SOLUTIONS} />
      <Reveal delay={200}>
        <p className="mt-8 max-w-3xl text-body text-text-muted">
          An honest note: Pay with QIE works for small amounts while QIEDEX liquidity is thin
          (roughly $130 to $140 per swap), and cashing out to a bank account is coming soon through
          licensed partners.
        </p>
      </Reveal>
    </Section>
  );
}
