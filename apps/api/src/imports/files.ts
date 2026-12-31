/** Turns an uploaded CSV, Excel or PDF file into a table of text. */
import { BadRequestException } from '@nestjs/common';
import Papa from 'papaparse';
import { readPdfTable } from './pdf';
import type { Table } from './statement';

export type FileKind = 'CSV' | 'XLSX' | 'PDF';
export const MAX_ROWS = 3000;

export function kindOf(buffer: Buffer): FileKind {
  if (buffer.subarray(0, 4).toString() === '%PDF') return 'PDF';
  if (buffer.subarray(0, 2).toString() === 'PK') return 'XLSX';
  if (buffer.subarray(0, 4).toString('hex') === 'd0cf11e0') {
    throw new BadRequestException('Old .xls files are not supported. Save it as .xlsx or CSV.');
  }
  return 'CSV';
}

const cell = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2);
  return String(value).trim();
};

export async function readTable(buffer: Buffer, password?: string): Promise<{ kind: FileKind; table: Table }> {
  const kind = kindOf(buffer);
  let table: Table;
  if (kind === 'CSV') {
    if (buffer.includes(0)) throw new BadRequestException('This is not a text, Excel or PDF file');
    const parsed = Papa.parse<string[]>(buffer.toString('utf8').replace(/^\uFEFF/, ''), { skipEmptyLines: 'greedy' });
    table = parsed.data.map((row) => row.map(cell));
  } else if (kind === 'XLSX') {
    try {
      const { default: readXlsxFile } = await import('read-excel-file/node');
      const sheets = await readXlsxFile(buffer);
      const largest = [...sheets].sort((a, b) => b.data.length - a.data.length)[0];
      table = largest.data.map((row) => row.map(cell));
    } catch {
      throw new BadRequestException('This Excel file could not be read');
    }
  } else {
    table = await readPdfTable(buffer, password);
  }
  if (table.length < 1) throw new BadRequestException('No rows were found in this file');
  if (table.length > MAX_ROWS) throw new BadRequestException(`Split the file: at most ${MAX_ROWS} rows at a time`);
  return { kind, table };
}
