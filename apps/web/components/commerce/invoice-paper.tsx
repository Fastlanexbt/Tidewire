import type { InvoicePaperData } from '@/lib/api';
import { formatDateUtc } from '@/lib/format';
import { PAPER } from '@/lib/paper-layout';

/**
 * InvoicePaper (DESIGN_SYSTEM §3): the invoice as a sheet of paper. The editor's live preview, the drawer, the public
 * page and the PDF all show the SAME data in the SAME order with the SAME words (lib/paper-layout.ts), so what the
 * sender previews is what the customer receives. Presentational only: no hooks, no business rules.
 */
export function InvoicePaper({
  paper,
  logoUrl,
}: {
  paper: InvoicePaperData;
  logoUrl?: string | null;
}) {
  return (
    <article
      aria-label={`${PAPER.title} ${paper.number}`}
      className="rounded-card border border-border bg-surface p-5 text-[13px] leading-5 text-text shadow-soft sm:p-8"
    >
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[22px] leading-7 font-semibold">{PAPER.title}</h2>
          <p className="text-text-muted">{paper.number}</p>
        </div>
        <div className="flex items-center gap-2 text-right font-semibold">
          {logoUrl ? <img src={logoUrl} alt="" className="size-8 rounded object-contain" /> : null}
          <span>{paper.organizationName}</span>
        </div>
      </header>

      <section className="mt-6 grid grid-cols-2 gap-4">
        <div>
          <p className="text-[11px] tracking-wide text-text-muted uppercase">{PAPER.billedTo}</p>
          <p className="font-semibold">{paper.customer.name || '—'}</p>
          {paper.customer.email ? <p className="break-all">{paper.customer.email}</p> : null}
          {paper.customer.addressLine ? <p>{paper.customer.addressLine}</p> : null}
          {paper.customer.taxId ? <p>Tax ID {paper.customer.taxId}</p> : null}
        </div>
        <div className="text-right">
          <p className="text-[11px] tracking-wide text-text-muted uppercase">{PAPER.issued}</p>
          <p>{formatDateUtc(paper.issueDate)}</p>
          <p className="mt-1.5 text-[11px] tracking-wide text-text-muted uppercase">{PAPER.due}</p>
          <p>{formatDateUtc(paper.dueDate)}</p>
        </div>
      </section>

      <table className="mt-6 w-full border-collapse">
        <caption className="sr-only">Line items</caption>
        <thead>
          <tr className="border-b border-border-strong text-left text-[11px] tracking-wide text-text-muted uppercase">
            <th scope="col" className="py-1.5 pr-2 font-medium">
              {PAPER.columns.description}
            </th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium">
              {PAPER.columns.quantity}
            </th>
            <th scope="col" className="hidden px-2 py-1.5 text-right font-medium sm:table-cell">
              {PAPER.columns.unitPrice}
            </th>
            <th scope="col" className="py-1.5 pl-2 text-right font-medium">
              {PAPER.columns.amount}
            </th>
          </tr>
        </thead>
        <tbody>
          {paper.lines.length === 0 ? (
            <tr>
              <td colSpan={4} className="py-3 text-text-muted">
                No lines yet
              </td>
            </tr>
          ) : (
            paper.lines.map((line, index) => (
              <tr key={index} className="border-b border-border align-top">
                <td className="py-2 pr-2 break-words">{line.description || '—'}</td>
                <td className="t-amount px-2 py-2 text-right">{line.quantity}</td>
                <td className="t-amount hidden px-2 py-2 text-right sm:table-cell">
                  {line.unitPrice.display}
                </td>
                <td className="t-amount py-2 pl-2 text-right">{line.amount.display}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      <dl className="mt-4 ml-auto w-full max-w-[16rem] space-y-1">
        <Total label={PAPER.totals.subtotal} value={paper.subtotal.display} />
        {paper.discount.units !== '0' ? (
          <Total label={PAPER.totals.discount} value={`−${paper.discount.display}`} />
        ) : null}
        {paper.tax.units !== '0' ? (
          <Total label={PAPER.totals.tax(paper.taxRate)} value={paper.tax.display} />
        ) : null}
        <Total
          strong
          divided
          label={PAPER.totals.total}
          value={`${paper.total.display} ${PAPER.currency}`}
        />
        {paper.paid.units !== '0' ? (
          <Total label={PAPER.totals.paid} value={paper.paid.display} />
        ) : null}
        <Total
          strong
          label={PAPER.totals.due}
          value={`${paper.amountDue.display} ${PAPER.currency}`}
        />
      </dl>

      {paper.notes ? (
        <section className="mt-6">
          <p className="text-[11px] tracking-wide text-text-muted uppercase">{PAPER.notes}</p>
          <p className="whitespace-pre-line">{paper.notes}</p>
        </section>
      ) : null}
      <p className="mt-6 text-[11px] text-text-muted">{paper.footer ?? PAPER.payNote}</p>
    </article>
  );
}

function Total({
  label,
  value,
  strong = false,
  divided = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
  divided?: boolean;
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 ${strong ? 'font-semibold' : ''} ${
        divided ? 'border-t border-border-strong pt-1' : ''
      }`}
    >
      <dt>{label}</dt>
      <dd className="t-amount">{value}</dd>
    </div>
  );
}
