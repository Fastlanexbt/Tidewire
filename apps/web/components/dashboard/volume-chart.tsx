import { formatAmount } from '@tidewire/core/money';

/**
 * The volume chart: completed incoming and outgoing money per UTC day (grouped bars). Two series, so a legend is always
 * shown; colors are the design tokens success-600 and info-600 (validated: lightness band, chroma, color-blind and
 * normal-vision separation, contrast). Thin bars with rounded data ends, a quiet grid, one y scale, and a table of the
 * same numbers under "View as a table" so nothing depends on color or on seeing the bars. Drawn as SVG on the server:
 * the numbers come from exact bigint sums and are only converted to heights here.
 */

const IN_COLOR = 'var(--color-success-600)';
const OUT_COLOR = 'var(--color-info-600)';

interface Point {
  date: string;
  inUnits: string;
  outUnits: string;
}

/** The smallest 1, 2, 5 × 10^k that is at least `max` (exact bigint math): a tidy top for the y axis. */
export function niceMax(max: bigint): bigint {
  if (max <= 0n) return 100_000_000n; // 100.00 when there is nothing to show
  let magnitude = 1n;
  while (magnitude * 10n <= max) magnitude *= 10n;
  for (const step of [1n, 2n, 5n, 10n]) {
    if (step * magnitude >= max) return step * magnitude;
  }
  return 10n * magnitude;
}

const W = 640;
const H = 220;
const PAD = { left: 56, right: 8, top: 10, bottom: 26 };

const shortDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};

const axisAmount = (units: bigint) => formatAmount(units, 6, { minFraction: 0 });

export function VolumeChart({ series }: { series: Point[] }) {
  const peak = series.reduce((m, p) => {
    const a = BigInt(p.inUnits);
    const b = BigInt(p.outUnits);
    return m > a ? (m > b ? m : b) : a > b ? a : b;
  }, 0n);
  const top = niceMax(peak);
  const empty = peak === 0n;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const slot = plotW / Math.max(1, series.length);
  const barW = Math.min(8, Math.max(2, slot / 2 - 1));
  // A height in pixels from an exact ratio (display only; the sums themselves never touch floating point).
  const height = (units: bigint) => (Number((units * 10_000n) / top) / 10_000) * plotH;
  const ticks = [0n, top / 2n, top];
  const labelEvery = series.length > 31 ? 14 : series.length > 14 ? 5 : 1;

  return (
    <figure className="space-y-3">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-caption text-text-muted">
        <span>Completed payments per day (US dollars)</span>
        <ul className="flex gap-4" aria-label="Legend">
          <li className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-sm"
              style={{ background: IN_COLOR }}
            />
            Incoming
          </li>
          <li className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-sm"
              style={{ background: OUT_COLOR }}
            />
            Outgoing
          </li>
        </ul>
      </figcaption>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={
          empty
            ? 'No completed payments in this period'
            : `Bar chart of completed incoming and outgoing payments per day, highest day ${formatAmount(peak)} USD`
        }
        className="h-auto w-full"
      >
        {ticks.map((t) => {
          const y = PAD.top + plotH - height(t);
          return (
            <g key={t.toString()}>
              <line
                x1={PAD.left}
                x2={W - PAD.right}
                y1={y}
                y2={y}
                stroke="var(--color-border)"
                strokeWidth="1"
              />
              <text
                x={PAD.left - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="11"
                fill="var(--color-text-muted)"
              >
                {axisAmount(t)}
              </text>
            </g>
          );
        })}
        {series.map((p, i) => {
          const x0 = PAD.left + i * slot + slot / 2;
          const inH = height(BigInt(p.inUnits));
          const outH = height(BigInt(p.outUnits));
          return (
            <g key={p.date}>
              <title>
                {`${shortDate(p.date)}: incoming ${formatAmount(BigInt(p.inUnits))} USD, outgoing ${formatAmount(BigInt(p.outUnits))} USD`}
              </title>
              {/* a wider invisible target so a thin bar is easy to hover */}
              <rect x={x0 - slot / 2} y={PAD.top} width={slot} height={plotH} fill="transparent" />
              {inH > 0 ? (
                <rect
                  x={x0 - barW - 1}
                  y={PAD.top + plotH - inH}
                  width={barW}
                  height={inH}
                  rx="2"
                  fill={IN_COLOR}
                />
              ) : null}
              {outH > 0 ? (
                <rect
                  x={x0 + 1}
                  y={PAD.top + plotH - outH}
                  width={barW}
                  height={outH}
                  rx="2"
                  fill={OUT_COLOR}
                />
              ) : null}
              {i % labelEvery === 0 || i === series.length - 1 ? (
                <text
                  x={x0}
                  y={H - 8}
                  textAnchor="middle"
                  fontSize="11"
                  fill="var(--color-text-muted)"
                >
                  {shortDate(p.date)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      {empty ? (
        <p className="text-caption text-text-muted">No completed payments in this period yet.</p>
      ) : null}

      <details className="text-body">
        <summary className="cursor-pointer text-caption font-medium text-brand-600">
          View as a table
        </summary>
        <div className="mt-2 max-h-64 overflow-auto">
          <table className="w-full text-caption">
            <caption className="sr-only">Completed payments per day</caption>
            <thead>
              <tr className="text-left text-text-muted">
                <th scope="col" className="py-1 pr-4 font-medium">
                  Day
                </th>
                <th scope="col" className="py-1 pr-4 text-right font-medium">
                  Incoming (USD)
                </th>
                <th scope="col" className="py-1 text-right font-medium">
                  Outgoing (USD)
                </th>
              </tr>
            </thead>
            <tbody>
              {series.map((p) => (
                <tr key={p.date} className="border-t border-border">
                  <th scope="row" className="py-1 pr-4 text-left font-normal">
                    {p.date}
                  </th>
                  <td className="t-amount py-1 pr-4 text-right">
                    {formatAmount(BigInt(p.inUnits))}
                  </td>
                  <td className="t-amount py-1 text-right">{formatAmount(BigInt(p.outUnits))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
