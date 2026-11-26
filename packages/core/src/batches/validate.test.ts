import { describe, expect, it } from 'vitest';
import { batchTotals } from './service';
import {
  BatchFileError,
  MAX_BATCH_ROWS,
  readBatchCsv,
  summarizeRows,
  validateBatchCsv,
  validateRows,
} from './validate';
import type { BatchFacts } from './validate';

const A = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const B = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const C = '0x90F79bf6EB2c4f870365E785982E1f101E93b906';
/** A distinct valid address per number. */
const w = (n: number) => `0x${String(n).padStart(40, '0')}`;
const NO_FACTS: BatchFacts = { recipients: new Map(), ownWallets: new Set() };
const codes = (row: { errors: { code: string }[] }) => row.errors.map((e) => e.code);

describe('validateRows: every rule from API_SPECIFICATION §8', () => {
  it('accepts a good row, checksums a lower-case wallet and numbers rows like a spreadsheet (header = row 1)', () => {
    const [r] = validateRows(
      [
        {
          name: 'Ada',
          email: 'ada@example.com',
          wallet: A.toLowerCase(),
          amount: '1,250.50',
          reference: 'March',
        },
      ],
      NO_FACTS,
    );
    expect(r).toMatchObject({ row: 2, wallet: A, amountUnits: 1_250_500_000n, errors: [] });
  });

  it('name_required, invalid_address, amount_invalid and amount_too_many_decimals', () => {
    const rows = validateRows(
      [
        { name: ' ', wallet: A, amount: '1' },
        { name: 'x', wallet: '0x123', amount: '1' },
        { name: 'x', wallet: w(1), amount: 'abc' },
        { name: 'x', wallet: w(2), amount: '0' },
        { name: 'x', wallet: w(3), amount: '-5' },
        { name: 'x', wallet: w(4), amount: '1e3' },
        { name: 'x', wallet: w(5), amount: '5.1234567' },
        { name: 'x', wallet: w(6), amount: '' },
      ],
      NO_FACTS,
    );
    expect(rows.map(codes)).toEqual([
      ['name_required'],
      ['invalid_address'],
      ['amount_invalid'],
      ['amount_invalid'],
      ['amount_invalid'],
      ['amount_invalid'],
      ['amount_too_many_decimals'],
      ['amount_invalid'],
    ]);
  });

  it('an address with the wrong letter case is normalized to its checksummed form (same rule as the recipients form)', () => {
    const wrongCase = '0x70997970c51812dc3a010c7d01b50e0d17dc79C8';
    const [r] = validateRows([{ name: 'x', wallet: wrongCase, amount: '1' }], NO_FACTS);
    expect(r).toMatchObject({ wallet: A, errors: [] });
  });

  it('duplicate_wallet marks the LATER rows (case-insensitively), not the first', () => {
    const rows = validateRows(
      [
        { name: 'one', wallet: A, amount: '1' },
        { name: 'two', wallet: B, amount: '1' },
        { name: 'three', wallet: A.toLowerCase(), amount: '1' },
      ],
      NO_FACTS,
    );
    expect(rows.map(codes)).toEqual([[], [], ['duplicate_wallet']]);
  });

  it('wallet_is_own_wallet, an existing recipient is matched, an archived one is refused', () => {
    const facts: BatchFacts = {
      recipients: new Map([
        [B.toLowerCase(), { id: 'rec_b', archived: false }],
        [C.toLowerCase(), { id: 'rec_c', archived: true }],
      ]),
      ownWallets: new Set([A.toLowerCase()]),
    };
    const rows = validateRows(
      [
        { name: 'me', wallet: A, amount: '1' },
        { name: 'known', wallet: B, amount: '1' },
        { name: 'gone', wallet: C, amount: '1' },
      ],
      facts,
    );
    expect(rows.map(codes)).toEqual([['wallet_is_own_wallet'], [], ['recipient_archived']]);
    expect(rows[1]?.recipientId).toBe('rec_b');
  });

  it('refuses a bad email and an over-long name or reference; a blank email is fine', () => {
    const rows = validateRows(
      [
        { name: 'a', email: 'not-an-email', wallet: A, amount: '1' },
        { name: 'a'.repeat(121), wallet: B, amount: '1' },
        { name: 'a', wallet: C, amount: '1', reference: 'r'.repeat(201) },
        {
          name: 'a',
          email: '',
          wallet: '0x90F79bf6EB2c4f870365E785982E1f101E93b907'.toLowerCase(),
          amount: '1',
        },
      ],
      NO_FACTS,
    );
    expect(rows.slice(0, 3).map(codes)).toEqual([
      ['email_invalid'],
      ['name_too_long'],
      ['reference_too_long'],
    ]);
    expect(codes(rows[3] as never)).not.toContain('email_invalid');
  });

  it('collects several errors on one row', () => {
    const [r] = validateRows([{ name: '', wallet: 'nope', amount: 'x' }], NO_FACTS);
    expect(codes(r as never)).toEqual(['name_required', 'invalid_address', 'amount_invalid']);
  });
});

describe('readBatchCsv: the file as a whole', () => {
  const HEADER = 'name,email,wallet,amount,reference';

  it('reads the template layout; the header is case-insensitive, columns may be reordered, extra columns are ignored', () => {
    const rows = readBatchCsv(`\uFEFFAmount, Wallet ,NAME,notes\r\n10,${A},Ada,hello\r\n`);
    expect(rows).toEqual([{ name: 'Ada', email: '', wallet: A, amount: '10', reference: '' }]);
  });

  it('reads quoted names with commas and quotes', () => {
    const rows = readBatchCsv(`${HEADER}\n"Smith, Ada ""AJ""",,${A},5,\n`);
    expect(rows[0]?.name).toBe('Smith, Ada "AJ"');
  });

  it('refuses an empty file, a header with no rows, missing columns and a broken quote', () => {
    for (const [text, reason] of [
      ['', 'empty_file'],
      [`${HEADER}\n`, 'empty_file'],
      ['name,wallet\nAda,0x1', 'missing_columns'],
      [`${HEADER}\n"Ada,,${A},1,`, 'bad_csv'],
    ] as const) {
      try {
        readBatchCsv(text);
        throw new Error(`expected a refusal for ${JSON.stringify(text)}`);
      } catch (e) {
        expect(e).toBeInstanceOf(BatchFileError);
        expect((e as BatchFileError).reason).toBe(reason);
        expect((e as BatchFileError).status).toBe(422);
      }
    }
  });

  it('allows exactly 200 rows and refuses 201 with a plain sentence; refuses a file over 1 MB', () => {
    const line = (i: number) => `P${i},,${A},1,`;
    const make = (n: number) =>
      `${HEADER}\n${Array.from({ length: n }, (_, i) => line(i)).join('\n')}`;
    expect(readBatchCsv(make(MAX_BATCH_ROWS))).toHaveLength(200);
    expect(() => readBatchCsv(make(201))).toThrow(/at most 200/);
    expect(() => readBatchCsv(`${HEADER}\n${'x'.repeat(1024 * 1024 + 1)}`)).toThrow(BatchFileError);
  });

  it('the template as downloaded is refused row by row until the placeholders are replaced (never pays them)', () => {
    const v = validateBatchCsv(
      `${HEADER}\nAda Okafor,ada@example.com,0xREPLACE_WITH_ADAS_WALLET,125.50,March\nLagos Design Co,,0xREPLACE_WITH_THEIR_WALLET,300,Invoice 1042`,
      NO_FACTS,
    );
    expect(v.validCount).toBe(0);
    expect(v.rows.map(codes)).toEqual([['invalid_address'], ['invalid_address']]);
  });
});

describe('summarizeRows and batchTotals', () => {
  it('totals only the VALID rows', () => {
    const v = summarizeRows(
      validateRows(
        [
          { name: 'a', wallet: A, amount: '10.00' },
          { name: 'b', wallet: B, amount: 'oops' },
          { name: 'c', wallet: C, amount: '2.50' },
        ],
        NO_FACTS,
      ),
    );
    expect(v).toMatchObject({ validCount: 2, errorCount: 1, totalUnits: 12_500_000n });
  });

  it('the fee is the SUM of each line’s own floored fee, like the router (not the fee of the total)', () => {
    // 0.25% of 0.000199 (199 units) = 0.4975 → floor 0 per line; of the total 597 units = 1.49 → floor 1.
    const t = batchTotals([199n, 199n, 199n], 25);
    expect(t.totalUnits).toBe(597n);
    expect(t.feeUnits).toBe(0n);
    expect((597n * 25n) / 10_000n).toBe(1n); // what a wrong "fee of the total" would charge
    expect(t.senderPaysUnits).toBe(597n);
    // 400 units: 400 × 25 / 10000 = 1 per line.
    expect(batchTotals([400n, 400n], 25)).toEqual({
      totalUnits: 800n,
      feeUnits: 2n,
      senderPaysUnits: 802n,
    });
  });
});
