import { formatAmount } from '@tidewire/core/money';
import { Logo } from '@/components/brand/logo';
import { Reveal } from './reveal';

/**
 * The dashboard preview under the hero: three cards on dark sea-green surfaces, with SAMPLE data and a label that
 * says so. The numbers are made-up base units shown through the same formatter the app uses; nothing here is a real
 * account. Labels are mono uppercase, amounts large and tight.
 */

const SAMPLE = {
  balance: 12_480_000_000n,
  available: 9_240_000_000n,
  reserved: 3_240_000_000n,
  receivedThisMonth: 16_500_000_000n,
  invoicePaid: 3_200_000_000n,
  invoicesPaid: 5,
};

function Stat({ label, units }: { label: string; units: bigint }) {
  return (
    <div className="tw-tile-dark">
      <p className="t-eyebrow text-brand-200">{label}</p>
      <p className="t-amount-lg mt-2 text-text-inverse">{formatAmount(units)}</p>
    </div>
  );
}

export function HeroPreview() {
  return (
    <figure aria-label="Sample workspace" className="m-0">
      <div className="tw-preview">
        {/* minmax(0,1fr): a card may never be wider than the screen (at 320px the balance figure is the widest thing in it). */}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 lg:grid-cols-[1.45fr_1fr]">
          <Reveal className="tw-card-dark flex flex-col justify-between gap-8">
            <div>
              <div className="flex items-start justify-between gap-4">
                <p className="t-eyebrow text-brand-200">Balance</p>
                <span className="tw-chip tw-chip-soft">QUSDC on QIE</span>
              </div>
              <p className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-text-inverse">
                <span className="text-[clamp(40px,5.4vw,64px)] font-semibold leading-none tracking-[-0.04em] tabular-nums">
                  {formatAmount(SAMPLE.balance)}
                </span>
                <span className="text-body-lg font-medium text-brand-200">QUSDC</span>
              </p>
              <div className="mt-8 grid gap-3 sm:grid-cols-3">
                <Stat label="Available" units={SAMPLE.available} />
                <Stat label="Reserved for invoices" units={SAMPLE.reserved} />
                <Stat label="Received this month" units={SAMPLE.receivedThisMonth} />
              </div>
            </div>
            <p className="text-body text-brand-200">
              Non-custodial · Only you can approve payments
            </p>
          </Reveal>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5">
            <Reveal delay={100} className="tw-card-dark">
              <p className="t-eyebrow text-brand-200">Settlement · November</p>
              <p className="mt-4 text-[26px] font-semibold leading-8 tracking-[-0.03em] text-text-inverse">
                {SAMPLE.invoicesPaid} invoices paid · ${formatAmount(SAMPLE.receivedThisMonth)}
              </p>
              <p className="mt-2 text-body text-brand-100">
                Each one shows its fee before the payer confirms.
              </p>
              <p className="mt-5 flex items-center gap-2.5 text-body text-brand-100">
                <span aria-hidden="true" className="tw-dot-live" />
                Every amount verified on-chain
              </p>
            </Reveal>

            <Reveal delay={200} className="tw-invoice-card">
              <div className="flex items-center justify-between gap-3">
                <Logo tone="light" />
                <span className="tw-chip tw-chip-amber">Paid</span>
              </div>
              <p className="mt-6 text-body text-brand-100">Sample invoice</p>
              <p className="mt-1 text-[34px] font-semibold leading-10 tracking-[-0.035em] text-text-inverse tabular-nums">
                {formatAmount(SAMPLE.invoicePaid)}{' '}
                <span className="text-body-lg font-medium text-brand-100">QUSDC</span>
              </p>
              <p className="mt-4 text-body text-brand-100">Paid · verified on QIE</p>
            </Reveal>
          </div>
        </div>
      </div>
      <figcaption className="t-eyebrow mt-4 text-center text-text-muted">
        Sample workspace
      </figcaption>
    </figure>
  );
}
