import { readTable } from '../../src/imports/files';
import { fingerprints, parseAmount, parseDate, readRows, statementEnds, suggestMapping } from '../../src/imports/statement';
import { tableFromWords } from '../../src/imports/pdf';
import { makePdf, samplePdf } from '../fixtures/pdf';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

it('reads the date styles used on statements and rejects impossible ones', () => {
  for (const text of ['2025-03-05', '05/03/2025', '05-03-25', '5 Mar 2025', '05-MAR-2025', 'Mar 5, 2025', '05/03/2025 14:22']) {
    expect(parseDate(text)).toBe('2025-03-05');
  }
  expect(parseDate('03/05/2025', 'MDY')).toBe('2025-03-05');
  for (const bad of ['', 'Total', '31/02/2025', '13/13/2025', '1234']) expect(parseDate(bad)).toBeNull();
});

it('reads amounts as exact signed text', () => {
  expect(['Rs. 1,234.5', 'PKR 500', '(75.00)', '20 DR', '20 CR', '30.00-', '-Rs 5', '0', '12.500'].map(parseAmount))
    .toEqual(['1234.50', '500.00', '-75.00', '-20.00', '20.00', '-30.00', '-5.00', '0.00', '12.50']);
  for (const bad of ['', '-', 'abc', '1.005', '1e5']) expect(parseAmount(bad)).toBeNull();
});

it('finds the header, reads debit and credit columns and skips notes', () => {
  const table = [
    ['Account statement'],
    ['Txn Date', 'Description', 'Ref No', 'Debit', 'Credit', 'Balance'],
    ['01/02/2025', 'Salary', 'A1', '', '1,000.00', '1,500.00'],
    ['02/02/2025', 'Shop', 'A2', '200.00', '0.00', '1,300.00'],
    ['', 'Closing totals', '', '200.00', '1,000.00', ''],
    ['03/02/2025', 'Broken', '', 'x', '', '1,300.00'],
  ];
  const mapping = suggestMapping(table);
  expect(mapping).toMatchObject({ headerRow: 1, date: 0, description: [1], reference: 2, debit: 3, credit: 4, balance: 5 });
  const rows = readRows(table, mapping);
  expect(rows.map((r) => [r.date, r.amount, r.problem])).toEqual([
    ['2025-02-01', '1000.00', null],
    ['2025-02-02', '-200.00', null],
    ['2025-02-03', null, 'The amount could not be read'],
  ]);
  expect(statementEnds(rows.slice(0, 2))).toEqual({
    opening: { asOf: '2025-01-31', amount: '500.00' }, closing: { asOf: '2025-02-02', amount: '1300.00' },
  });
  expect(statementEnds([rows[1], rows[0]])?.opening.amount).toBe('500.00'); // newest first
});

it('tells identical lines in one file apart, and matches them across files', () => {
  const rows = readRows([['Date', 'Description', 'Amount'], ['01/01/2025', 'Tea', '-50'], ['01/01/2025', 'Tea', '-50']], {
    headerRow: 0, date: 0, description: [1], amount: 2, dateOrder: 'DMY', invertSign: false,
  });
  const [a, b] = fingerprints('acc', rows);
  expect(a.fingerprint).toBe(b.fingerprint);
  expect([a.ordinal, b.ordinal]).toEqual([0, 1]);
  expect(fingerprints('other', rows)[0].fingerprint).not.toBe(a.fingerprint);
});

it('reads CSV, Excel and PDF files', async () => {
  const csv = await readTable(Buffer.from('\uFEFFDate;Details;Amount\n01/01/2025;"Shop; city";-5\n'));
  expect(csv).toMatchObject({ kind: 'CSV', table: [['Date', 'Details', 'Amount'], ['01/01/2025', 'Shop; city', '-5']] });

  const xlsx = await readTable(readFileSync(join(__dirname, '../fixtures/statement.xlsx')));
  expect(xlsx.kind).toBe('XLSX');
  expect(xlsx.table[3]).toEqual(['2025-03-02', 'ATM cash', '2000.10', '', '58000.40']);

  const pdf = await readTable(samplePdf());
  expect(pdf).toMatchObject({
    kind: 'PDF',
    table: [
      ['Date', 'Description', 'Amount', 'Balance'],
      ['01/04/2025', 'Salary April', '50000.00', '51000.00'],
      ['03/04/2025', 'ATM withdrawal', '-2000.00', '49000.00'],
      ['05/04/2025', 'Service charges', '-25.50', '48974.50'],
    ],
  });
});

it('leaves a PDF amount unread when its direction cannot be known', () => {
  const word = (text: string, x: number, y: number) => ({ text, x, y, width: text.length * 6, page: 1 });
  const table = tableFromWords([word('01/04/2025', 40, 700), word('Transfer', 120, 700), word('500.00', 380, 700)]);
  expect(table[1]).toEqual(['01/04/2025', 'Transfer', '', '']);
});

it('explains files it cannot use', async () => {
  await expect(readTable(Buffer.from('d0cf11e0a1b11ae1', 'hex'))).rejects.toThrow('.xlsx');
  await expect(readTable(Buffer.from('PK not really'))).rejects.toThrow('could not be read');
  await expect(readTable(Buffer.from('%PDF-1.4 broken'))).rejects.toThrow('could not be read');
  await expect(readTable(makePdf([]))).rejects.toThrow('no text');
  await expect(readTable(Buffer.from([1, 0, 2]))).rejects.toThrow('not a text');
});
