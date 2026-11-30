import { IconCard, Section } from './landing-ui';
import type { IconName, TileTone } from './landing-ui';
import { Reveal } from './reveal';

/** "What you control": the keys and the fees. The published rates themselves are the Fees section right after this one. */

const POINTS: { tone: TileTone; icon: IconName; title: string; body: string }[] = [
  {
    tone: 'sage',
    icon: 'shield',
    title: 'Your keys stay on your device',
    body: 'Connect QIE Wallet or any EVM wallet, or create a wallet in your browser. The keys never leave your device, and the Tidewire server cannot move your funds.',
  },
  {
    tone: 'amber',
    icon: 'eye',
    title: 'Every fee is shown first',
    body: 'The Tidewire fee and the small network fee, paid in QIE, are shown before you confirm. Only you approve a payment.',
  },
];

export function Control() {
  return (
    <Section
      id="control"
      eyebrow="What you control"
      title="Your keys, your approval, every fee in view."
    >
      <ul className="grid gap-5 md:grid-cols-2">
        {POINTS.map((point, index) => (
          <li key={point.title}>
            <Reveal delay={index * 100} className="h-full">
              <IconCard tone={point.tone} icon={point.icon} title={point.title}>
                {point.body}
              </IconCard>
            </Reveal>
          </li>
        ))}
      </ul>
    </Section>
  );
}
