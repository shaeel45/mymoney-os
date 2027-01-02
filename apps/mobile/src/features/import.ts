export interface Mapping {
  headerRow: number; date: number; description: number[]; reference?: number; amount?: number;
  debit?: number; credit?: number; balance?: number; dateOrder: 'DMY' | 'MDY'; invertSign: boolean;
}

export interface ImportRow {
  id: string; line: number; date: string | null; description: string; amount: string | null;
  status: 'NEW' | 'DUPLICATE' | 'MATCH' | 'BEFORE_CUTOFF' | 'INVALID';
  decision: 'IMPORT' | 'LINK' | 'SKIP';
  categoryId: string | null; otherAccountId: string | null; matchEntryId: string | null; note: string | null; saved: boolean;
}

export interface ImportView {
  id: string; accountId: string; accountName: string; fileName: string; mapping: Mapping; sample: string[][];
  openingDate: string | null;
  suggestedOpening: { asOf: string; amount: string } | null;
  statementClosing: { asOf: string; amount: string } | null;
  summary: {
    total: number; toImport: number; toLink: number; needCategory: number; saved: number; skipped: number;
    duplicates: number; beforeCutoff: number; unreadable: number;
  };
  rows: ImportRow[];
}

export const columnOptions = (mapping: Mapping, sample: string[][]) => {
  const header = sample[mapping.headerRow] ?? [];
  const width = Math.max(header.length, ...sample.map((r) => r.length));
  return Array.from({ length: width }, (_, i) => ({ value: String(i), label: header[i]?.trim() || `Column ${i + 1}` }));
};

/** Keeps only one way of reading amounts, which is what the server accepts. */
export function withAmountMode(mapping: Mapping, mode: 'one' | 'two'): Mapping {
  const { amount, debit, credit, ...rest } = mapping;
  return mode === 'one'
    ? { ...rest, amount: amount ?? debit ?? 0 }
    : { ...rest, debit: debit ?? amount ?? 0, credit: credit ?? (amount ?? debit ?? 0) + 1 };
}

export interface Progress { posted: number; linked: number; failed: { line: number; reason: string }[]; remaining: number }

/** Saves a statement a few rows at a time and stops if a step makes no headway. */
export async function saveAll(step: () => Promise<Progress>, onProgress: (done: number, remaining: number) => void) {
  const failed: Progress['failed'] = [];
  let done = 0;
  for (;;) {
    const result = await step();
    done += result.posted + result.linked;
    failed.push(...result.failed);
    onProgress(done, result.remaining);
    const moved = result.posted + result.linked + result.failed.length;
    if (result.remaining === 0 || moved === 0) return { done, failed, remaining: result.remaining };
  }
}

export function rowState(row: ImportRow): string {
  if (row.saved) return 'Saved';
  if (row.decision === 'SKIP') return row.note ?? 'Skipped';
  if (row.decision === 'LINK') return row.note ?? 'Links to your entry';
  if (!row.categoryId && !row.otherAccountId) return 'Choose a category';
  return row.note ?? 'Will be imported';
}
