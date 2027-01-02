/**
 * Best-effort text extraction from a statement PDF. Every line that starts with a date
 * becomes a row. Scanned pages (pictures) have no text and cannot be read.
 */
import { BadRequestException } from '@nestjs/common';
import { parseAmount, parseDate } from './statement';
import type { Table } from './statement';

export interface Word { text: string; x: number; y: number; width: number; page: number }

const MONEY = /^\(?-?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}\)?-?$/;
const DATE_AT_START = /^(\d{4}-\d{2}-\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[- ][A-Za-z]{3}[- ,]*\d{2,4}|[A-Za-z]{3} \d{1,2},? \d{4})/;

function lines(words: Word[]) {
  const sorted = [...words].sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  const out: Word[][] = [];
  for (const word of sorted) {
    const line = out[out.length - 1];
    if (line && line[0].page === word.page && Math.abs(line[0].y - word.y) <= 2.5) line.push(word);
    else out.push([word]);
  }
  return out.map((line) => line.sort((a, b) => a.x - b.x));
}

const paisa = (v: string) => BigInt(v.replace('.', ''));

export function tableFromWords(words: Word[]): Table {
  const table: Table = [['Date', 'Description', 'Amount', 'Balance']];
  let outColumn: number | null = null;
  let inColumn: number | null = null;
  let previous: bigint | null = null;

  for (const line of lines(words)) {
    const whole = line.map((w) => w.text).join(' ').trim();
    const right = (re: RegExp) => {
      const word = line.find((w) => re.test(w.text.trim()));
      return word ? word.x + word.width : null;
    };
    const dateMatch = DATE_AT_START.exec(whole);
    if (!dateMatch || !parseDate(dateMatch[1])) {
      // Column headings tell money out from money in; numbers are right-aligned under them.
      const out = right(/^(debit|withdrawals?|money out|paid out)\b/i);
      const into = right(/^(credit|deposits?|money in|paid in)\b/i);
      if (out !== null && into !== null) [outColumn, inColumn] = [out, into];
      const opening = /(opening|brought forward|previous) ?balance/i.test(whole) && line.filter((w) => MONEY.test(w.text)).pop();
      if (opening) previous = paisa(parseAmount(opening.text)!);
      continue;
    }

    const numbers = line.filter((w) => MONEY.test(w.text.trim()));
    let skip = dateMatch[1].length;
    const description = line
      .filter((w) => {
        if (skip > 0) { skip -= w.text.length + 1; return false; }
        return !numbers.includes(w);
      })
      .map((w) => w.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    const balanceWord = numbers.length >= 2 ? numbers[numbers.length - 1] : null;
    const balance = balanceWord ? paisa(parseAmount(balanceWord.text)!) : null;
    const moving = numbers.slice(0, balanceWord ? -1 : undefined).filter((w) => paisa(parseAmount(w.text)!) !== 0n);
    let amount = '';
    if (moving.length === 1) {
      const value = parseAmount(moving[0].text)!.replace('-', '');
      const size = paisa(value);
      const end = moving[0].x + moving[0].width;
      if (balance !== null && previous !== null && balance - previous === size) amount = value;
      else if (balance !== null && previous !== null && previous - balance === size) amount = `-${value}`;
      else if (outColumn !== null && inColumn !== null) {
        amount = Math.abs(end - outColumn) < Math.abs(end - inColumn) ? `-${value}` : value;
      } else if (/^\(|-/.test(moving[0].text)) amount = `-${value}`;
      // Otherwise the direction is unknown, and the row is left for the owner to see as unreadable.
    }
    if (balance !== null) previous = balance;
    table.push([dateMatch[1], description, amount, balanceWord ? parseAmount(balanceWord.text)! : '']);
  }
  return table;
}

export async function readPdfTable(buffer: Buffer, password?: string): Promise<Table> {
  const { getDocumentProxy } = await import('unpdf');
  const words: Word[] = [];
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buffer), { password });
    if (pdf.numPages > 100) throw new BadRequestException('Split the file: at most 100 pages at a time');
    for (let page = 1; page <= pdf.numPages; page++) {
      const content = await (await pdf.getPage(page)).getTextContent();
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        words.push({ text: item.str.trim(), x: item.transform[4], y: item.transform[5], width: item.width, page });
      }
    }
  } catch (e) {
    if (e instanceof BadRequestException) throw e;
    if ((e as Error).name === 'PasswordException') {
      throw new BadRequestException(password ? 'Wrong PDF password' : 'This PDF is password protected. Enter its password.');
    }
    throw new BadRequestException('This PDF could not be read');
  }
  if (!words.length) throw new BadRequestException('This PDF has no text (it may be a scan). Download a CSV or Excel statement instead.');
  const table = tableFromWords(words);
  if (table.length < 2) throw new BadRequestException('No transaction lines were found in this PDF');
  return table;
}
