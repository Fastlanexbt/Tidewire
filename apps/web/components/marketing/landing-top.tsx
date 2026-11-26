import { mulBps } from '@tidewire/core/money';
import { AmountDisplay } from '@/components/app/amount-display';
import { FeeBreakdown } from '@/components/app/fee-breakdown';
import { StatusBadge } from '@/components/app/status-badge';
import { ButtonLink } from '@/components/ui/button-link';
import { PUBLISHED_FEES } from '@/lib/fees';

/** Landing: the hero, the three steps, and the feature grid (DESIGN_SYSTEM §5 Landing row). */

export function Hero() {
  // The example is a labelled illustration of the fee math, not a real invoice.
  const amount = 1_000_000_000n;
  const fee = mulBps(amount, PUBLISHED_FEES.collectionBps);
  return (
    <section aria-labelledby="hero" className="mx-auto max-w-content px-4 py-16 lg:px-8 lg:py-24">
      <div className="grid items-center gap-12 lg:grid-cols-[1.15fr_1fr]">
        <div>
          <p className="t-caption mb-4 text-brand-600">Borderless payments, built on QIE</p>
          <h1 id="hero" className="t-display text-text">
            Get paid across borders. Pay your team the same day.
          </h1>
          <p className="mt-6 max-w-xl text-body-lg text-text-muted">
            Invoice global clients and pay your team anywhere, in digital dollars on QIE. Payments
            settle in seconds, you see every fee before you confirm, and Tidewire never holds your
            money.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/register" size="lg">
              Start free
            </ButtonLink>
            <ButtonLink href="#how-it-works" variant="secondary" size="lg">
              See how it works
            </ButtonLink>
          </div>
        </div>

        <figure
          aria-label="Example invoice, for illustration"
          className="rounded-xl border border-border bg-surface p-6 shadow-md"
        >
          <figcaption className="t-caption mb-4 flex items-center justify-between text-text-muted">
            <span>Example invoice</span>
            <StatusBadge kind="invoice" status="PAID" />
          </figcaption>
          <p className="text-caption text-text-muted">Brand design, November</p>
          <div className="mt-1 mb-5">
            <AmountDisplay units={amount} size="xl" />
          </div>
          <FeeBreakdown
            kind="collection"
            amountUnits={amount}
            feeUnits={fee}
            feeBps={PUBLISHED_FEES.collectionBps}
            netUnits={amount - fee}
          />
          <p className="mt-3 text-caption text-text-muted">
            An illustration of how the fee is shown. Your own payments show their real numbers.
          </p>
        </figure>
      </div>
    </section>
  );
}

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
];

export function HowItWorks() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-title"
      className="border-y border-border bg-surface"
    >
      <div className="mx-auto max-w-content px-4 py-16 lg:px-8">
        <h2 id="how-title" className="text-h1 font-semibold text-text">
          How it works
        </h2>
        <ol className="mt-8 grid gap-6 md:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="rounded-lg border border-border bg-bg p-6">
              <span
                aria-hidden="true"
                className="t-amount mb-4 flex size-8 items-center justify-center rounded-full bg-brand-600 text-text-inverse"
              >
                {index + 1}
              </span>
              <h3 className="text-h3 font-semibold text-text">{step.title}</h3>
              <p className="mt-2 text-body text-text-muted">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const FEATURES = [
  {
    title: 'Invoices',
    body: 'Professional invoices with a public payment page and automatic paid status.',
  },
  {
    title: 'Payment links',
    body: 'Share a link or QR code for a fixed amount, once or many times.',
  },
  {
    title: 'Payouts',
    body: 'Pay a contractor or supplier anywhere in seconds, to a saved recipient.',
  },
  { title: 'Batch payouts', body: 'Pay up to 200 people in one transaction from a CSV file.' },
  {
    title: 'Receipts',
    body: 'Every payment gets a receipt that links to its confirmation on QIE.',
  },
  {
    title: 'Pay with QIE',
    body: 'A payer holding QIE can still pay a dollar invoice; you receive dollars.',
  },
];

export function Features() {
  return (
    <section
      id="features"
      aria-labelledby="features-title"
      className="mx-auto max-w-content px-4 py-16 lg:px-8"
    >
      <h2 id="features-title" className="text-h1 font-semibold text-text">
        Everything for getting paid and paying out
      </h2>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((feature) => (
          <li
            key={feature.title}
            className="rounded-lg border border-border bg-surface p-6 shadow-xs"
          >
            <h3 className="text-h3 font-semibold text-text">{feature.title}</h3>
            <p className="mt-2 text-body text-text-muted">{feature.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
