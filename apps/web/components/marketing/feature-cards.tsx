import type { CSSProperties } from 'react';
import { formatBps } from '@/components/app/fee-breakdown';
import { PUBLISHED_FEES } from '@/lib/fees';
import { Section } from './landing-ui';
import { Reveal } from './reveal';

/** The three feature cards, each with a small looping diagram (CSS animation, off under prefers-reduced-motion). */

/** The animation order of an element (landing.css reads --i to stagger its delay). */
const seq = (i: number) => ({ '--i': i }) as CSSProperties;

const svgProps = {
  role: 'img',
  viewBox: '0 0 280 150',
  className: 'h-auto w-full',
} as const;

/** An invoice sheet whose lines draw in, then a "paid" tick. */
function InvoiceDiagram() {
  return (
    <svg {...svgProps} aria-label="An invoice with line items that is then marked paid">
      <rect
        x="70"
        y="10"
        width="140"
        height="130"
        rx="14"
        fill="var(--color-surface)"
        stroke="var(--color-border-strong)"
      />
      <rect x="86" y="26" width="52" height="8" rx="4" fill="var(--color-text)" />
      <g fill="var(--color-border-strong)">
        <rect className="tw-grow" style={seq(0)} x="86" y="50" width="108" height="6" rx="3" />
        <rect className="tw-grow" style={seq(1)} x="86" y="66" width="92" height="6" rx="3" />
        <rect className="tw-grow" style={seq(2)} x="86" y="82" width="100" height="6" rx="3" />
      </g>
      <rect x="86" y="106" width="48" height="16" rx="8" fill="var(--color-brand-900)" />
      <g className="tw-tick" style={seq(5)}>
        <circle cx="178" cy="114" r="14" fill="var(--color-accent-400)" />
        <path
          d="M171 114l5 5 9-10"
          fill="none"
          stroke="var(--color-brand-900)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
}

/** QIE on the left, QUSDC on the right, QIEDEX in the middle, with a dashed line moving between them. */
function SwapDiagram() {
  return (
    <svg {...svgProps} aria-label="QIE swapped to QUSDC through QIEDEX">
      <rect className="tw-node" x="14" y="52" width="76" height="46" rx="23" />
      <rect className="tw-node" x="190" y="52" width="76" height="46" rx="23" />
      <rect
        x="104"
        y="58"
        width="72"
        height="34"
        rx="17"
        fill="var(--color-accent-50)"
        stroke="var(--color-accent-400)"
      />
      <path className="tw-dash" d="M90 75 H104" />
      <path className="tw-dash" d="M176 75 H190" />
      <g
        fontFamily="var(--font-mono)"
        fontSize="13"
        fontWeight="500"
        textAnchor="middle"
        fill="var(--color-text)"
      >
        <text x="52" y="80">
          QIE
        </text>
        <text x="228" y="80">
          QUSDC
        </text>
        <text x="140" y="79" fontSize="11" fill="var(--color-text-muted)">
          QIEDEX
        </text>
      </g>
      <path className="tw-dash" d="M52 52 C52 20 228 20 228 52" />
    </svg>
  );
}

const CHECKS = ['Amount', 'Token', 'Network', 'Recipient'];

/** A checklist that ticks in one by one: "4 of 4 passed". */
function ChecklistDiagram() {
  return (
    <svg
      {...svgProps}
      aria-label="A checklist: amount, token, network and recipient, 4 of 4 passed"
    >
      {CHECKS.map((label, index) => (
        <g key={label} transform={`translate(40 ${14 + index * 28})`}>
          <rect
            width="200"
            height="22"
            rx="11"
            fill="var(--color-surface)"
            stroke="var(--color-border-strong)"
          />
          <text
            x="40"
            y="15"
            fontSize="12"
            fontFamily="var(--font-sans)"
            fontWeight="500"
            fill="var(--color-text)"
          >
            {label}
          </text>
          <circle cx="14" cy="11" r="7" fill="var(--color-surface-2)" />
          <g className="tw-tick" style={seq(index + 1)}>
            <circle cx="14" cy="11" r="7" fill="var(--color-brand-600)" />
            <path
              d="M10.6 11.2l2.4 2.4 4.2-4.6"
              fill="none"
              stroke="var(--color-text-inverse)"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </g>
      ))}
      <text
        x="140"
        y="146"
        fontSize="11"
        textAnchor="middle"
        fontFamily="var(--font-mono)"
        fill="var(--color-text-muted)"
      >
        4 OF 4 PASSED
      </text>
    </svg>
  );
}

const FEATURES = [
  {
    title: 'Invoice and get paid',
    body: 'Send a link or QR code. Your client pays from their phone, and the invoice turns paid by itself once QIE confirms it.',
    Diagram: InvoiceDiagram,
  },
  {
    title: 'Pay with QIE',
    body: 'A payer holding QIE can swap to dollars at checkout on invoices and payment links, then pay. You still receive exact QUSDC.',
    Diagram: SwapDiagram,
  },
  {
    title: 'Checked before you sign',
    body: 'The amount, token, network and recipient come from the server and are checked again before your wallet is asked to sign.',
    Diagram: ChecklistDiagram,
  },
];

export function Features() {
  return (
    <Section id="features" eyebrow="Features" title="Everything for getting paid, in one flow.">
      <ul className="grid gap-5 lg:grid-cols-3">
        {FEATURES.map(({ title, body, Diagram }, index) => (
          <li key={title}>
            <Reveal delay={index * 100} className="h-full">
              <div className="tw-card tw-lift flex h-full flex-col">
                <div className="rounded-card bg-surface-2 p-4">
                  <Diagram />
                </div>
                <h3 className="mt-6 text-[20px] font-semibold leading-7 tracking-tight text-text">
                  {title}
                </h3>
                <p className="mt-2 text-body-lg text-text-muted">{body}</p>
              </div>
            </Reveal>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Fee transparency (kept from the earlier landing page): the published rates in one line each. */
export function FeeStrip() {
  const rows = [
    {
      label: 'Invoices and payment links',
      value: formatBps(PUBLISHED_FEES.collectionBps),
      note: 'Taken from what you receive.',
    },
    {
      label: 'Payouts you send',
      value: formatBps(PUBLISHED_FEES.payoutBps),
      note: 'No Tidewire fee on money you pay out.',
    },
    {
      label: 'Most Tidewire can ever charge',
      value: formatBps(PUBLISHED_FEES.capBps),
      note: 'A hard limit written into the contract.',
    },
  ];
  return (
    <Section
      id="fees"
      eyebrow="Fees"
      title="Fees you can read in one line."
      intro="There is also a small network fee, paid in QIE, which we show before you confirm. No monthly fee."
    >
      <dl className="grid gap-5 sm:grid-cols-3">
        {rows.map((row, index) => (
          // The Reveal div is the <dl>'s direct child and holds the <dt> and <dd>, as the list structure requires.
          <Reveal key={row.label} delay={index * 100} className="tw-card h-full">
            <dt className="t-eyebrow text-text-muted">{row.label}</dt>
            <dd className="mt-4 text-[44px] font-semibold leading-none tracking-[-0.04em] text-text tabular-nums">
              {row.value}
            </dd>
            <dd className="mt-3 text-body-lg text-text-muted">{row.note}</dd>
          </Reveal>
        ))}
      </dl>
    </Section>
  );
}
