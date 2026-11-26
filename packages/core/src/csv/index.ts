/**
 * CSV in and out, with no dependency. Used by the batch upload (parse), the batch report and the payments export
 * (write). The writer is CSV-INJECTION SAFE: a spreadsheet treats a cell that starts with `=`, `+`, `-`, `@`, a tab or a
 * carriage return as a formula, and a name, reference or recipient typed by someone else can start with one of
 * them. Such text cells get a leading apostrophe so they open as plain text (OWASP "CSV Injection").
 */

export class CsvParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CsvParseError';
  }
}

/** The text of a CSV file as rows of cells. Handles a BOM, quotes, "" escapes, CRLF / LF / CR and quoted newlines. */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let touched = false; // anything seen on this line (a lone empty line is skipped)

  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (touched || row.some((c) => c !== '')) rows.push(row);
    row = [];
    touched = false;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') {
      // A quote opens a quoted cell only at the start of a cell; mid-cell it is a plain character.
      if (cell === '') {
        inQuotes = true;
        touched = true;
      } else cell += ch;
    } else if (ch === ',') {
      touched = true;
      endCell();
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else {
      touched = true;
      cell += ch;
    }
  }
  if (inQuotes) throw new CsvParseError('A quoted value is never closed (a missing " somewhere)');
  if (touched || cell !== '' || row.length > 0) endRow();
  return rows;
}

export type CsvValue = string | number | bigint | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

/** One cell, escaped. Numbers and bigints are numbers (never prefixed); every string is treated as untrusted text. */
export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Rows as CSV text with CRLF line endings; `bom` adds the UTF-8 mark so Excel reads accented names correctly. */
export function toCsv(
  rows: readonly (readonly CsvValue[])[],
  options: { bom?: boolean } = {},
): string {
  const body = rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  return `${options.bom ? '\uFEFF' : ''}${body}\r\n`;
}
