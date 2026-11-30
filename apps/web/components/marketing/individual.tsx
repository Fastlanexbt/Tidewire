import { IconCard, Section } from './landing-ui';
import type { IconName, TileTone } from './landing-ui';
import { Reveal } from './reveal';

/**
 * "For individuals": what a person with an Individual account does in the app. Every line is a page that exists (Home,
 * Send, Receive, Swap, History) and works on QIE Mainnet today.
 */

const THINGS: { tone: TileTone; icon: IconName; title: string; body: string }[] = [
  {
    tone: 'green',
    icon: 'link',
    title: 'Pay an invoice or a payment link',
    body: 'Open the link, see the fee first and pay from your own wallet. You do not need an account to pay.',
  },
  {
    tone: 'amber',
    icon: 'users',
    title: 'Send to an address or an @handle',
    body: 'Type a wallet address or a Tidewire @handle, check the amount and the fee, and send.',
  },
  {
    tone: 'sage',
    icon: 'doc',
    title: 'Request payment',
    body: 'Make a payment link for an amount and share it in any chat. It shows as paid when QIE confirms it.',
  },
  {
    tone: 'green',
    icon: 'coins',
    title: 'Balances in one place',
    body: 'Your QIE and QUSDC balances with a dollar total, read from QIE and refreshed as you go.',
  },
  {
    tone: 'amber',
    icon: 'clock',
    title: 'History with live status',
    body: 'Everything you sent, received or requested, with its status updating as it confirms on QIE.',
  },
];

export function Individual() {
  return (
    <Section
      id="individual"
      eyebrow="For individuals"
      title="A simple account for your own money, too."
      intro="Sign up with your email, then connect a wallet or create one in your browser."
    >
      <ul className="grid gap-5 md:grid-cols-3">
        {THINGS.map((thing, index) => (
          <li key={thing.title}>
            <Reveal delay={index * 100} className="h-full">
              <IconCard tone={thing.tone} icon={thing.icon} title={thing.title}>
                {thing.body}
              </IconCard>
            </Reveal>
          </li>
        ))}
      </ul>
      <Reveal delay={200}>
        <p className="mt-8 max-w-3xl text-body text-text-muted">
          You can also swap between QIE and QUSDC in the app.
        </p>
      </Reveal>
    </Section>
  );
}
