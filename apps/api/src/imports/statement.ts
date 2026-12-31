/** Pure statement logic: a table of text in, dated and signed transactions out. */
import { createHash } from 'node:crypto';

export type Table = string[][];
export type DateOrder = 'DMY' | 'MDY';

export interface Mapping {
  headerRow: number;
  date: number;
  description: number[];
  reference?: number;
  /** Either one signed amount column, or separate money-out and money-in columns. */
  amount?: number;
  debit?: number;
  credit?: number;
  balance?: number;
  dateOrder: DateOrder;
  /** For files where money going out is shown as a positive amount. */
  invertSign: boolean;
}

export interface ParsedRow {
  line: number;
  date: string | null;
  description: string;
  reference: string | null;
  /** Signed decimal text. Positive is money into the account. */
  amount: string | null;
  balance: string | null;
  problem: string | null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function parseDate(input: string, order: DateOrder = 'DMY'): string | null {
  const text = input.trim();
  let y: number, m: number, d: number;
  let match: RegExpExecArray | null;
  if ((match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(text))) {
    [y, m, d] = [+match[1], +match[2], +match[3]];
  } else if ((match = /^(\d{1,2})[-/. ]([A-Za-z]{3,9})[-/., ]+(\d{2}|\d{4})(?: .*)?$/.exec(text))) {
    [d, m, y] = [+match[1], MONTHS.indexOf(match[2].slice(0, 3).toLowerCase()) + 1, +match[3]];
  } else if ((match = /^([A-Za-z]{3,9})[ -](\d{1,2})[, -]+(\d{4})(?: .*)?$/.exec(text))) {
    [m, d, y] = [MONTHS.indexOf(match[1].slice(0, 3).toLowerCase()) + 1, +match[2], +match[3]];
  } else if ((match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?: .*)?$/.exec(text))) {
    [d, m, y] = [+match[1], +match[2], +match[3]];
    if (order === 'MDY') [d, m] = [m, d];
  } else {
    return null;
  }
  if (y < 100) y += 2000;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d || y < 1990 || y > 2100) return null;
  return date.toISOString().slice(0, 10);
}

/** "Rs. 1,234.50", "(500)", "500 DR", "750.00-" and so on. Returns signed text with 2 places. */
export function parseAmount(input: string): string | null {
  let text = input.trim().replace(/^(PKR|Rs\.?)\s*/i, '');
  if (!text || text === '-') return null;
  let negative = false;
  const suffix = /\s*(DR|CR)\.?$/i.exec(text);
  if (suffix) {
    negative = suffix[1].toUpperCase() === 'DR';
    text = text.slice(0, -suffix[0].length);
  }
  if (/^\(.*\)$/.test(text)) [negative, text] = [true, text.slice(1, -1)];
  if (text.endsWith('-')) [negative, text] = [true, text.slice(0, -1)];
  text = text.trim();
  if (text.startsWith('-')) [negative, text] = [true, text.slice(1)];
  if (text.startsWith('+')) text = text.slice(1);
  text = text.replace(/^(PKR|Rs\.?)\s*/i, '').replace(/,/g, '').trim();
  const number = /^(\d{1,15})(?:\.(\d+))?$/.exec(text);
  // More than two real decimals is not money; trailing zeros are fine.
  if (!number || /[1-9]/.test((number[2] ?? '').slice(2))) return null;
  const whole = number[1].replace(/^0+(?=\d)/, '');
  const paisa = (number[2] ?? '').slice(0, 2).padEnd(2, '0');
  const zero = whole === '0' && paisa === '00';
  return `${negative && !zero ? '-' : ''}${whole}.${paisa}`;
}

const HEADERS = {
  date: /^(txn |transaction |value |posting )?date( ?& ?time)?$|^date/i,
  description: /desc|detail|narration|particular|remarks|transaction type|^type$/i,
  reference: /ref|cheque|chq|instrument|trx id|transaction id|^tid$/i,
  amount: /^(txn |transaction )?amount( \(.*\))?$/i,
  debit: /debit|withdraw|paid out|money out|^dr$/i,
  credit: /credit|deposit|paid in|money in|^cr$/i,
  balance: /balance/i,
};

/** Finds the header line and guesses the columns. The owner checks and can change the result. */
export function suggestMapping(table: Table): Mapping {
  let headerRow = 0;
  let best = 0;
  table.slice(0, 40).forEach((row, i) => {
    const score = Object.values(HEADERS).filter((re) => row.some((cell) => re.test(cell.trim()))).length;
    if (score > best) [headerRow, best] = [i, score];
  });
  const header = (table[headerRow] ?? []).map((c) => c.trim());
  const find = (re: RegExp) => {
    const i = header.findIndex((c) => re.test(c));
    return i < 0 ? undefined : i;
  };
  const date = find(HEADERS.date) ?? 0;
  const debit = find(HEADERS.debit);
  const credit = find(HEADERS.credit);
  const description = header.flatMap((c, i) => (HEADERS.description.test(c) && i !== date ? [i] : []));
  return {
    headerRow,
    date,
    description: description.length ? description : [Math.min(1, header.length - 1)],
    reference: find(HEADERS.reference),
    ...(debit !== undefined && credit !== undefined ? { debit, credit } : { amount: find(HEADERS.amount) ?? debit ?? credit }),
    balance: find(HEADERS.balance),
    dateOrder: 'DMY',
    invertSign: false,
  };
}

const flip = (v: string) => (v.startsWith('-') ? v.slice(1) : v === '0.00' ? v : `-${v}`);

export function readRows(table: Table, mapping: Mapping): ParsedRow[] {
  const rows: ParsedRow[] = [];
  table.forEach((cells, line) => {
    if (line <= mapping.headerRow || cells.every((c) => !c.trim())) return;
    const at = (i: number | undefined) => (i === undefined ? '' : (cells[i] ?? '').trim());
    const date = parseDate(at(mapping.date), mapping.dateOrder);
    const description = mapping.description.map(at).filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 200);
    let amount: string | null;
    let problem: string | null = null;
    if (mapping.amount !== undefined) {
      amount = parseAmount(at(mapping.amount));
    } else {
      const out = parseAmount(at(mapping.debit));
      const into = parseAmount(at(mapping.credit));
      const has = (v: string | null) => v !== null && v !== '0.00';
      if (has(out) && has(into)) [amount, problem] = [null, 'Both money in and money out are filled'];
      else if (has(into)) amount = into!.replace('-', '');
      else if (has(out)) amount = `-${out!.replace('-', '')}`;
      else amount = out ?? into;
    }
    if (amount !== null && mapping.invertSign) amount = flip(amount);
    // Lines with neither a date nor an amount are page headings, totals and notes.
    if (!date && (amount === null || !at(mapping.date))) return;
    if (!problem) {
      if (!date) problem = 'The date could not be read';
      else if (amount === null) problem = 'The amount could not be read';
      else if (amount === '0.00') problem = 'The amount is zero';
    }
    rows.push({
      line: line + 1,
      date,
      description: description || 'No description',
      reference: at(mapping.reference) || null,
      amount,
      balance: parseAmount(at(mapping.balance)),
      problem,
    });
  });
  return rows;
}

/** For matching descriptions that differ only in reference numbers. */
export const normalize = (description: string) =>
  description.toLowerCase().replace(/[^a-z]+/g, ' ').trim();

/**
 * Identifies a statement line across files. Two identical lines in one file are
 * different transactions, so each gets its own ordinal.
 */
export function fingerprints(accountId: string, rows: ParsedRow[]) {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const identity = [accountId, r.date, r.amount, r.description.toLowerCase().replace(/\s+/g, ' '), r.reference ?? ''].join('|');
    const fingerprint = createHash('sha256').update(identity).digest('hex');
    const ordinal = seen.get(fingerprint) ?? 0;
    seen.set(fingerprint, ordinal + 1);
    return { fingerprint, ordinal };
  });
}

const paisa = (v: string) => BigInt(v.replace('.', ''));
const text = (v: bigint) => {
  const digits = (v < 0n ? -v : v).toString().padStart(3, '0');
  return `${v < 0n ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
};

/**
 * What the balance column says about the ends of the statement. Works for oldest-first and
 * newest-first files; returns nulls when the running balance does not add up.
 */
export function statementEnds(rows: ParsedRow[]) {
  const usable = rows.filter((r) => !r.problem && r.balance !== null);
  if (!usable.length || usable.length !== rows.filter((r) => !r.problem).length) return null;
  const chains = (list: ParsedRow[]) =>
    list.every((r, i) => i === 0 || paisa(list[i - 1].balance!) + paisa(r.amount!) === paisa(r.balance!));
  const ordered = chains(usable) ? usable : chains([...usable].reverse()) ? [...usable].reverse() : null;
  if (!ordered) return null;
  const first = ordered[0];
  const last = ordered[ordered.length - 1];
  const before = new Date(Date.parse(`${first.date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return {
    opening: { asOf: before, amount: text(paisa(first.balance!) - paisa(first.amount!)) },
    closing: { asOf: last.date!, amount: last.balance! },
  };
}
