/**
 * Parsing and formatting for the two non-money numbers on an invoice: the quantity of a line (up to three decimals,
 * stored ×1000 as an integer) and the tax rate (a percentage with up to two decimals, stored as basis points).
 * Integer string work only: no floating point anywhere near a price (CLAUDE.md rule 1).
 */

export class InvoiceNumberError extends RangeError {
  constructor(message: string) {
    super(message);
    this.name = 'InvoiceNumberError';
  }
}

const MAX_QUANTITY_WHOLE = 1_000_000;

/** "1.5" → 1500. At most three decimals; zero is allowed only as "0" is not a useful quantity, so it is refused. */
export function parseQuantityMilli(input: string): number {
  const text = input.trim();
  const match = /^(\d{1,7})(?:\.(\d{1,3}))?$/.exec(text);
  if (!match) throw new InvoiceNumberError('Enter a quantity such as 1 or 2.5 (up to 3 decimals)');
  const whole = Number.parseInt(match[1] as string, 10);
  const fraction = Number.parseInt((match[2] ?? '').padEnd(3, '0') || '0', 10);
  if (whole > MAX_QUANTITY_WHOLE) throw new InvoiceNumberError('That quantity is too large');
  const milli = whole * 1000 + fraction;
  if (milli === 0) throw new InvoiceNumberError('The quantity must be greater than zero');
  return milli;
}

/** 1500 → "1.5", 2000 → "2", 250 → "0.25". */
export function formatQuantityMilli(milli: number): string {
  const whole = (milli - (milli % 1000)) / 1000;
  const fraction = String(milli % 1000)
    .padStart(3, '0')
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/** "7.5" → 750 basis points; "0" → 0. Up to two decimals, at most 100. */
export function parseTaxRateBps(input: string): number {
  const text = input.trim() === '' ? '0' : input.trim();
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new InvoiceNumberError('Enter a tax rate such as 7.5 (up to 2 decimals)');
  const whole = Number.parseInt(match[1] as string, 10);
  const fraction = Number.parseInt((match[2] ?? '').padEnd(2, '0') || '0', 10);
  const bps = whole * 100 + fraction;
  if (bps > 10_000) throw new InvoiceNumberError('The tax rate cannot be more than 100%');
  return bps;
}

/** 750 → "7.5", 0 → "0", 825 → "8.25". */
export function formatTaxRateBps(bps: number): string {
  const whole = (bps - (bps % 100)) / 100;
  const fraction = String(bps % 100)
    .padStart(2, '0')
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/** Invoice number: prefix + zero-padded sequence, "INV-0007". */
export function formatInvoiceNumber(prefix: string, sequence: number): string {
  return `${prefix}-${String(sequence).padStart(4, '0')}`;
}
