import { formatBps } from '@/components/app/fee-breakdown';
import { PUBLISHED_FEES } from '@/lib/fees';
import { Section } from './landing-ui';
import { Reveal } from './reveal';

/** "How it works": four numbered steps on a thin line, then the flow diagram panel. */

const STEPS = [
  {
    title: 'Create an invoice',
    body: 'Add your customer and the amount. You get a link and a QR code to send in any chat or email.',
  },
  {
    title: 'Your client pays',
    body: 'They open the link on their phone and pay in digital dollars from their own wallet. No account needed.',
  },
  {
    title: 'Funds reach your wallet',
    body: 'The money goes straight to your wallet. Tidewire marks the invoice paid once QIE confirms it.',
  },
  {
    title: 'Everyone gets a receipt',
    body: 'Every payment gets a receipt with the exact fee and a link to its confirmation on QIE.',
  },
];

export function HowItWorks() {
  return (
    <Section
      id="how-it-works"
      eyebrow="How it works"
      title="From invoice to receipt in four steps."
    >
      <ol className="tw-steps grid gap-6 md:grid-cols-4">
        {STEPS.map((step, index) => (
          <li key={step.title}>
            {/* The circle stays grey until its step scrolls into view, then fills dark. */}
            <Reveal delay={index * 110}>
              <span aria-hidden="true" className="tw-step-dot">
                {index + 1}
              </span>
              <h3 className="mt-5 text-[20px] font-semibold leading-7 tracking-tight text-text">
                {step.title}
              </h3>
              <p className="mt-2 text-body-lg text-text-muted">{step.body}</p>
            </Reveal>
          </li>
        ))}
      </ol>
      <Reveal delay={150} className="mt-14">
        <FlowDiagram />
      </Reveal>
    </Section>
  );
}

/** The payment flow as a diagram: the payer, the Tidewire router and the payee, with the QUSDC moving between them. */
function FlowDiagram() {
  const fee = formatBps(PUBLISHED_FEES.collectionBps);
  return (
    <figure className="tw-panel m-0">
      <svg
        role="img"
        aria-label={`Payment flow: the payer pays QUSDC from their wallet to the Tidewire router, which sends it to the payee's wallet minus a ${fee} fee, and a receipt is issued.`}
        viewBox="0 0 900 250"
        className="h-auto w-full"
      >
        <path className="tw-dash" d="M230 100 H350" />
        <path className="tw-dash" d="M550 100 H670" />
        <path className="tw-dash" d="M450 132 V186" />

        {/* nodes */}
        <g>
          <rect className="tw-node" x="50" y="66" width="180" height="68" rx="34" />
          <rect className="tw-node" x="350" y="66" width="200" height="68" rx="34" />
          <rect className="tw-node" x="670" y="66" width="180" height="68" rx="34" />
          <rect className="tw-node" x="360" y="186" width="180" height="48" rx="24" />
        </g>
        <g
          fontSize="18"
          fontWeight="600"
          textAnchor="middle"
          fill="var(--color-text)"
          fontFamily="var(--font-sans)"
        >
          <text x="140" y="106">
            Payer
          </text>
          <text x="450" y="106">
            Tidewire router
          </text>
          <text x="760" y="106">
            Payee
          </text>
          <text x="450" y="216" fontSize="16">
            Receipt
          </text>
        </g>

        {/* small labels on the lines */}
        <g
          fontSize="13"
          textAnchor="middle"
          fill="var(--color-text-muted)"
          fontFamily="var(--font-mono)"
        >
          <rect
            x="248"
            y="56"
            width="84"
            height="26"
            rx="13"
            fill="var(--color-brand-50)"
            stroke="var(--color-brand-200)"
          />
          <text x="290" y="73">
            QUSDC
          </text>
          <rect
            x="566"
            y="56"
            width="88"
            height="26"
            rx="13"
            fill="var(--color-accent-50)"
            stroke="var(--color-accent-400)"
          />
          <text x="610" y="73">
            {fee} FEE
          </text>
          <rect
            x="462"
            y="148"
            width="92"
            height="26"
            rx="13"
            fill="var(--color-brand-50)"
            stroke="var(--color-brand-200)"
          />
          <text x="508" y="165">
            ON-CHAIN
          </text>
        </g>
      </svg>
      <figcaption className="t-eyebrow mt-4 text-center text-text-muted">
        Invoice · QUSDC · router · receipt
      </figcaption>
    </figure>
  );
}
