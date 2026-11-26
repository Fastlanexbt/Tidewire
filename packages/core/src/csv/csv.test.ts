import { describe, expect, it } from 'vitest';
import { csvCell, CsvParseError, parseCsv, toCsv } from './index';

describe('parseCsv', () => {
  it('reads plain rows, CRLF, LF and a final line without a newline', () => {
    expect(parseCsv('a,b\r\n1,2\n3,4')).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
    ]);
  });
  it('strips a BOM and skips empty lines', () => {
    expect(parseCsv('\uFEFFname,wallet\n\nAda,0x1\n\n')).toEqual([
      ['name', 'wallet'],
      ['Ada', '0x1'],
    ]);
  });
  it('handles quotes, escaped quotes, commas and newlines inside quotes', () => {
    expect(parseCsv('"Smith, Ada","she said ""hi""","line1\nline2"')).toEqual([
      ['Smith, Ada', 'she said "hi"', 'line1\nline2'],
    ]);
  });
  it('keeps empty cells', () => {
    expect(parseCsv('a,,c\n,,')).toEqual([
      ['a', '', 'c'],
      ['', '', ''],
    ]);
  });
  it('treats a quote in the middle of a cell as a plain character', () => {
    expect(parseCsv('5" pipe,x')).toEqual([['5" pipe', 'x']]);
  });
  it('refuses an unclosed quote', () => {
    expect(() => parseCsv('a,"oops\nb')).toThrow(CsvParseError);
  });
});

describe('csvCell and toCsv: CSV injection', () => {
  it.each(['=SUM(A1)', '+1+1', '-2+3', '@cmd', '\t=1', '\r=1'])(
    'a text cell starting with a formula character gets an apostrophe: %j',
    (value) => {
      expect(csvCell(value).replace(/^"/, '')).toMatch(/^'/);
    },
  );
  it('a malicious name cannot become a formula in the written file', () => {
    const out = toCsv([
      ['name', 'reference'],
      ['=HYPERLINK("http://evil","x")', '@SUM(1)'],
    ]);
    expect(out).toBe('name,reference\r\n"\'=HYPERLINK(""http://evil"",""x"")",\'@SUM(1)\r\n');
    // After parsing back, the cell starts with the apostrophe, not with "=": a spreadsheet shows it as text.
    const back = parseCsv(out);
    expect(back[1]?.[0]?.startsWith("'=")).toBe(true);
    expect(back[1]?.[1]?.startsWith("'@")).toBe(true);
  });
  it('numbers and bigints are written as they are, even when negative', () => {
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(-5n)).toBe('-5');
    expect(csvCell(12_500_000n)).toBe('12500000');
  });
  it('quotes commas, quotes and newlines, leaves null and undefined empty', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "x"')).toBe('"say ""x"""');
    expect(csvCell('a\nb')).toBe('"a\nb"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });
  it('writes CRLF rows and an optional BOM', () => {
    expect(
      toCsv([
        ['a', 'b'],
        [1, 2],
      ]),
    ).toBe('a,b\r\n1,2\r\n');
    expect(toCsv([['é']], { bom: true }).startsWith('\uFEFF')).toBe(true);
  });
});
