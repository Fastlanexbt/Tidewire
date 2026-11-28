import { Section } from './landing-ui';
import { Reveal } from './reveal';

/**
 * "One month with Tidewire": a vertical timeline with dark story cards alternating left and right and a soft grey
 * paragraph on the other side. It is an ILLUSTRATION built on sample names and amounts (labelled as such in the
 * intro); the product behaviour it describes (invoice, payment, receipt, batch payout, dashboard) is real.
 */

const EVENTS = [
  {
    date: 'Nov 1 · New contractor',
    title: 'The invoice goes out',
    who: ['MS', 'NW'],
    card: 'Maya’s studio invoices Northwind for 3,200.00 QUSDC. The link and QR code go out in one chat message.',
    note: 'No bank details to collect, and no account for the client to open.',
  },
  {
    date: 'Nov 4 · Payer pays',
    title: 'Northwind pays in QUSDC',
    who: ['NW'],
    card: 'The client opens the link on a phone, sees the fee first, approves the exact amount in their own wallet and pays.',
    note: 'If they only hold QIE, Pay with QIE swaps for the dollars needed at checkout.',
  },
  {
    date: 'Nov 4 · Receipt issued',
    title: 'QIE confirms, the invoice turns paid',
    who: ['MS'],
    card: 'After the confirmations, the invoice is marked paid and a receipt with the exact fee and a transaction link is issued.',
    note: 'Only a confirmed on-chain event can mark a payment complete, never the browser.',
  },
  {
    date: 'Nov 18 · Team payout',
    title: 'Two contractors paid from one file',
    who: ['MS'],
    card: 'Maya uploads a CSV and pays her contractors in a single transaction. Every line gets its own status.',
    note: 'The report downloads with each transaction ID, safe to open in a spreadsheet.',
  },
  {
    date: 'Nov 30 · Month closes',
    title: 'The ledger adds up',
    who: ['MS'],
    card: 'The dashboard shows what was collected, paid out and kept in fees, with every payment searchable and exportable.',
    note: 'Every number comes from completed payments, not estimates.',
  },
];

function Avatars({ who }: { who: string[] }) {
  return (
    <span className="flex gap-1.5">
      {who.map((initials) => (
        <span key={initials} aria-hidden="true" className="tw-avatar">
          {initials}
        </span>
      ))}
    </span>
  );
}

export function Story() {
  return (
    <Section
      id="story"
      eyebrow="One month with Tidewire"
      title="A month of getting paid and paying out."
      intro="An illustration with sample names and amounts. The steps are how the product really works."
    >
      <ol className="tw-timeline space-y-10 md:space-y-14">
        {EVENTS.map((event, index) => {
          const cardFirst = index % 2 === 0;
          return (
            <li
              key={event.title}
              className="relative pl-11 md:grid md:grid-cols-2 md:gap-20 md:pl-0"
            >
              <span
                aria-hidden="true"
                className="tw-timeline-dot absolute left-[8px] top-8 md:left-1/2 md:-ml-2"
              />
              <Reveal
                from={cardFirst ? 'left' : 'right'}
                className={`tw-card-dark tw-lift ${cardFirst ? '' : 'md:col-start-2'}`}
              >
                <div className="flex items-center justify-between gap-4">
                  <p className="t-eyebrow text-brand-200">{event.date}</p>
                  <Avatars who={event.who} />
                </div>
                <h3 className="mt-4 text-[22px] font-semibold leading-7 tracking-[-0.02em] text-text-inverse">
                  {event.title}
                </h3>
                <p className="mt-2 text-body-lg text-brand-100">{event.card}</p>
              </Reveal>
              <Reveal
                from={cardFirst ? 'right' : 'left'}
                delay={120}
                className={`mt-4 self-center md:mt-0 ${cardFirst ? 'md:col-start-2 md:row-start-1' : 'md:col-start-1 md:row-start-1 md:text-right'}`}
              >
                <p className="text-body-lg text-text-muted">{event.note}</p>
              </Reveal>
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
