import { getAddress, isAddress } from 'viem';
import { CsvParseError, parseCsv } from '../csv';
import { ValidationError } from '../errors';
import { AmountParseError, parseAmount } from '../money';

/**
 * Validation of a batch CSV (API_SPECIFICATION §8). Pure: the database facts it needs (the organization's existing
 * recipients and its own wallets) come in as plain data, so every rule is unit-tested without a database.
 * Columns: `name,email,wallet,amount,reference` (header required; `email` and `reference` optional).
 */

export const MAX_BATCH_ROWS = 200;
export const MAX_CSV_BYTES = 1024 * 1024;
export const TEMPLATE_HEADER = ['name', 'email', 'wallet', 'amount', 'reference'] as const;

export type RowErrorCode =
  | 'name_required'
  | 'name_too_long'
  | 'email_invalid'
  | 'invalid_address'
  | 'amount_invalid'
  | 'amount_too_many_decimals'
  | 'duplicate_wallet'
  | 'wallet_is_own_wallet'
  | 'recipient_archived'
  | 'reference_too_long';

export interface RowError {
  code: RowErrorCode;
  message: string;
}

export interface ValidatedRow {
  /** The row's number in the file as a spreadsheet shows it: the header is row 1, the first payment row 2. */
  row: number;
  name: string;
  email: string;
  /** Checksummed when it is a valid address, otherwise exactly what was typed. */
  wallet: string;
  /** The amount as typed (trimmed). */
  amount: string;
  amountUnits: bigint | null;
  reference: string;
  /** The organization's existing recipient with this wallet, if any (an unknown wallet creates one). */
  recipientId: string | null;
  errors: RowError[];
}

export interface BatchFacts {
  /** lower-case wallet → the organization's existing recipient. */
  recipients: ReadonlyMap<string, { id: string; archived: boolean }>;
  /** lower-case addresses of the organization's own wallets (you cannot pay yourself). */
  ownWallets: ReadonlySet<string>;
}

/** A problem with the file as a whole (no rows are checked). */
export class BatchFileError extends ValidationError {
  constructor(
    readonly reason:
      'empty_file' | 'file_too_large' | 'bad_csv' | 'missing_columns' | 'too_many_rows',
    message: string,
  ) {
    super(message);
    this.name = 'BatchFileError';
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface RawRow {
  name: string;
  email?: string;
  wallet: string;
  amount: string;
  reference?: string;
}

/** Applies every row rule to rows that already have their cells split out. `firstRow` is the spreadsheet row of rows[0]. */
export function validateRows(
  rows: readonly RawRow[],
  facts: BatchFacts,
  firstRow = 2,
): ValidatedRow[] {
  const seen = new Set<string>();
  return rows.map((raw, index) => {
    const errors: RowError[] = [];
    const name = raw.name.trim();
    const email = (raw.email ?? '').trim();
    const walletText = raw.wallet.trim();
    const amount = raw.amount.trim();
    const reference = (raw.reference ?? '').trim();

    if (name === '') errors.push({ code: 'name_required', message: 'Enter the recipient’s name' });
    else if (name.length > 120)
      errors.push({ code: 'name_too_long', message: 'The name is longer than 120 characters' });
    if (email !== '' && (email.length > 254 || !EMAIL.test(email)))
      errors.push({ code: 'email_invalid', message: 'The email address is not valid' });
    if (reference.length > 200)
      errors.push({
        code: 'reference_too_long',
        message: 'The reference is longer than 200 characters',
      });

    let wallet = walletText;
    let recipientId: string | null = null;
    if (!isAddress(walletText, { strict: false })) {
      errors.push({
        code: 'invalid_address',
        message:
          'This is not a valid wallet address (it starts with 0x and has 40 more characters)',
      });
    } else {
      wallet = getAddress(walletText);
      const key = wallet.toLowerCase();
      if (facts.ownWallets.has(key)) {
        errors.push({
          code: 'wallet_is_own_wallet',
          message: 'This is one of your own wallets. You cannot pay yourself.',
        });
      }
      if (seen.has(key)) {
        errors.push({
          code: 'duplicate_wallet',
          message: 'This wallet is already in an earlier row of the file',
        });
      }
      seen.add(key);
      const known = facts.recipients.get(key);
      if (known) {
        recipientId = known.id;
        if (known.archived) {
          errors.push({
            code: 'recipient_archived',
            message: 'This recipient is archived. Restore it on the Recipients page first.',
          });
        }
      }
    }

    let amountUnits: bigint | null = null;
    try {
      amountUnits = parseAmount(amount);
      if (amountUnits === 0n) {
        amountUnits = null;
        errors.push({ code: 'amount_invalid', message: 'The amount must be greater than zero' });
      }
    } catch (error) {
      if (!(error instanceof AmountParseError)) throw error;
      const tooMany = /decimal places/.test(error.message);
      errors.push({
        code: tooMany ? 'amount_too_many_decimals' : 'amount_invalid',
        message: tooMany
          ? 'At most 6 decimal places are allowed'
          : 'Enter an amount such as 125.50',
      });
    }

    return {
      row: firstRow + index,
      name,
      email,
      wallet,
      amount,
      amountUnits,
      reference,
      recipientId,
      errors,
    };
  });
}

/** Header (case-insensitive, extra columns ignored) → rows. Throws BatchFileError for a file that cannot be read. */
export function readBatchCsv(text: string): RawRow[] {
  if (new TextEncoder().encode(text).length > MAX_CSV_BYTES) {
    throw new BatchFileError('file_too_large', 'The file is larger than 1 MB');
  }
  let table: string[][];
  try {
    table = parseCsv(text);
  } catch (error) {
    if (error instanceof CsvParseError) throw new BatchFileError('bad_csv', error.message);
    throw error;
  }
  const [header, ...body] = table;
  if (!header) throw new BatchFileError('empty_file', 'The file is empty');
  const columns = header.map((h) => h.trim().toLowerCase());
  const missing = (['name', 'wallet', 'amount'] as const).filter((c) => !columns.includes(c));
  if (missing.length > 0) {
    throw new BatchFileError(
      'missing_columns',
      `The first row must name the columns. Missing: ${missing.join(', ')}. Download the template to see the layout.`,
    );
  }
  if (body.length === 0)
    throw new BatchFileError('empty_file', 'The file has a header but no payments');
  if (body.length > MAX_BATCH_ROWS) {
    throw new BatchFileError(
      'too_many_rows',
      `The file has ${body.length} rows. A batch can have at most ${MAX_BATCH_ROWS}: split it into two files.`,
    );
  }
  const at = (cells: string[], name: string) => cells[columns.indexOf(name)] ?? '';
  return body.map((cells) => ({
    name: at(cells, 'name'),
    email: at(cells, 'email'),
    wallet: at(cells, 'wallet'),
    amount: at(cells, 'amount'),
    reference: at(cells, 'reference'),
  }));
}

export interface BatchValidation {
  rows: ValidatedRow[];
  validCount: number;
  errorCount: number;
  /** Sum of the VALID rows, in base units. */
  totalUnits: bigint;
}

export function summarizeRows(rows: ValidatedRow[]): BatchValidation {
  const valid = rows.filter((r) => r.errors.length === 0);
  let totalUnits = 0n;
  for (const r of valid) totalUnits += r.amountUnits ?? 0n;
  return { rows, validCount: valid.length, errorCount: rows.length - valid.length, totalUnits };
}

export function validateBatchCsv(text: string, facts: BatchFacts): BatchValidation {
  return summarizeRows(validateRows(readBatchCsv(text), facts));
}

/**
 * The downloadable template: the header and two example rows. The wallets are deliberate PLACEHOLDERS that are not
 * valid addresses, so a template uploaded without editing is refused instead of paying a real-looking address.
 */
export function templateRows(): string[][] {
  return [
    [...TEMPLATE_HEADER],
    ['Ada Okafor', 'ada@example.com', '0xREPLACE_WITH_ADAS_WALLET', '125.50', 'March design work'],
    ['Lagos Design Co', '', '0xREPLACE_WITH_THEIR_WALLET', '300', 'Invoice 1042'],
  ];
}
