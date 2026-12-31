import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Injectable,
  NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put,
} from '@nestjs/common';
import { assignSchema, importUploadSchema, mappingSchema, type AssignInput, type ImportUpload, type MappingInput } from '@mymoney/contracts';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { toDate, toDay } from '../common/dates';
import { addDays } from '../common/schedule';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import * as rules from '../ledger/posting-rules';
import { LedgerService, type Tx } from '../ledger/ledger.service';
import { readTable } from './files';
import { fingerprints, normalize, readRows, statementEnds, suggestMapping, type Mapping, type Table } from './statement';

/** Rows posted per request, so a slow connection never has to wait for a whole statement. */
const CHUNK = 20;
/** A manual entry this many days either side of the statement date can be the same payment. */
const WINDOW = 2;

type Row = Prisma.ImportRowGetPayload<object>;
const standing = { reversedBy: { is: null }, type: { not: 'REVERSAL' } } satisfies Prisma.JournalEntryWhereInput;
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

@Injectable()
export class ImportsService {
  constructor(
    private readonly db: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  private async account(id: string) {
    const account = await this.db.ledgerAccount.findUnique({ where: { id } });
    if (!account || account.type !== 'ASSET' || account.kind === 'COMMITTEE') {
      throw new BadRequestException('Statements can be imported into a bank, wallet, cash or other asset account');
    }
    return account;
  }

  private async batch(id: string) {
    const batch = await this.db.importBatch.findUnique({ where: { id } });
    if (!batch) throw new NotFoundException('Import not found');
    return batch;
  }

  async upload(input: ImportUpload) {
    await this.account(input.accountId);
    const buffer = Buffer.from(input.contentBase64, 'base64');
    const { kind, table } = await readTable(buffer, input.password);
    const sha = createHash('sha256').update(buffer).digest('hex');
    // The mapping confirmed last time for this account is the best guess for this file.
    const saved = await this.db.setting.findUnique({ where: { key: `mapping:${input.accountId}:${kind}` } });
    const fresh = suggestMapping(table);
    let suggested = fresh;
    if (saved) {
      const { header, mapping } = JSON.parse(saved.value) as { header: string; mapping: Mapping };
      const row = table.findIndex((r) => r.join('|') === header);
      if (row >= 0) suggested = { ...mapping, headerRow: row };
    }
    const seenBefore = (await this.db.importBatch.count({ where: { accountId: input.accountId, fileSha256: sha } })) > 0;
    const batch = await this.db.$transaction(async (tx) => {
      const created = await tx.importBatch.create({
        data: { accountId: input.accountId, fileName: input.fileName, fileSha256: sha, kind, table, mapping: suggested as object },
      });
      await this.audit.record(tx, 'import.upload', 'ImportBatch', created.id, { kind, rows: table.length });
      return created;
    });
    return { id: batch.id, kind, seenBefore, mapping: suggested, sample: table.slice(0, suggested.headerRow + 6), rowCount: table.length };
  }

  /** Reads the rows with the chosen columns and works out what each one is. Posts nothing. */
  async map(id: string, mapping: MappingInput) {
    const batch = await this.batch(id);
    if (await this.db.importRow.count({ where: { batchId: id, entryId: { not: null } } })) {
      throw new ConflictException('Part of this import is already saved. Finish or undo it first.');
    }
    const table = batch.table as Table;
    const width = Math.max(...table.map((r) => r.length));
    const used = [mapping.date, ...mapping.description, mapping.amount, mapping.debit, mapping.credit, mapping.balance, mapping.reference];
    if (mapping.headerRow >= table.length || used.some((c) => c !== undefined && c >= width)) {
      throw new BadRequestException('A chosen column or header line is not in this file');
    }
    const parsed = readRows(table, mapping);
    if (!parsed.length) throw new BadRequestException('No transactions were found with these columns');
    const prints = fingerprints(batch.accountId, parsed);
    const found = await this.classify(batch.accountId, parsed, prints);

    await this.db.$transaction(async (tx) => {
      await tx.importRow.deleteMany({ where: { batchId: id } });
      await tx.importRow.createMany({
        data: parsed.map((r, i) => ({
          batchId: id,
          accountId: batch.accountId,
          line: r.line,
          date: r.date ? toDate(r.date) : null,
          description: r.description,
          reference: r.reference,
          amount: r.amount,
          balance: r.balance,
          ...prints[i],
          ...found[i],
        })),
      });
      await tx.importBatch.update({ where: { id }, data: { mapping: mapping as object } });
      const header = table[mapping.headerRow].join('|');
      const key = `mapping:${batch.accountId}:${batch.kind}`;
      const value = JSON.stringify({ header, mapping });
      await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    });
    return this.get(id);
  }

  /** Cut-off, duplicates, matches with entries already there, and category suggestions. */
  private async classify(accountId: string, parsed: ReturnType<typeof readRows>, prints: ReturnType<typeof fingerprints>) {
    const dates = parsed.flatMap((r) => (r.date ? [r.date] : [])).sort();
    const from = dates.length ? addDays(dates[0], -WINDOW) : '1990-01-01';
    const to = dates.length ? addDays(dates[dates.length - 1], WINDOW) : '1990-01-01';

    const [opening, earlier, entries, history] = await Promise.all([
      this.opening(this.db, accountId),
      this.db.importRow.findMany({ where: { accountId, entryId: { not: null } } }),
      this.db.journalEntry.findMany({
        where: { ...standing, type: { notIn: ['REVERSAL', 'OPENING'] }, occurredOn: { gte: toDate(from), lte: toDate(to) }, lines: { some: { accountId } } },
        include: { lines: true },
      }),
      this.db.importRow.findMany({ where: { entryId: { not: null }, decision: 'IMPORT' }, orderBy: { date: 'desc' }, take: 2000 }),
    ]);

    const liveIds = new Set(
      (await this.db.journalEntry.findMany({ where: { ...standing, id: { in: earlier.map((r) => r.entryId!) } }, select: { id: true } })).map((e) => e.id),
    );
    const already = new Set(earlier.filter((r) => liveIds.has(r.entryId!)).map((r) => `${r.fingerprint}:${r.ordinal}`));
    const taken = new Set(earlier.filter((r) => liveIds.has(r.entryId!)).map((r) => r.entryId!));

    const effect = (lines: { accountId: string; side: string; amount: Prisma.Decimal }[]) =>
      lines
        .filter((l) => l.accountId === accountId)
        .reduce((s, l) => (l.side === 'DEBIT' ? s.plus(l.amount) : s.minus(l.amount)), new Prisma.Decimal(0));
    const candidates = entries.filter((e) => !taken.has(e.id)).map((e) => ({ id: e.id, date: toDay(e.occurredOn), amount: effect(e.lines) }));

    const remembered = new Map<string, { categoryId: string | null; otherAccountId: string | null }>();
    for (const r of history) {
      const key = `${r.amount?.isNegative() ? '-' : '+'}${normalize(r.description)}`;
      if (!remembered.has(key)) remembered.set(key, { categoryId: r.categoryId, otherAccountId: r.otherAccountId });
    }
    const named = await this.db.ledgerAccount.findMany({ where: { archivedAt: null } });
    const byName = (name: string) => named.find((a) => a.name === name);
    const cash = named.find((a) => a.kind === 'CASH' && a.id !== accountId);

    return parsed.map((row, i) => {
      const base = { status: 'NEW' as const, decision: 'IMPORT' as const, categoryId: null as string | null, otherAccountId: null as string | null, matchEntryId: null as string | null, note: null as string | null };
      if (row.problem) return { ...base, status: 'INVALID' as const, decision: 'SKIP' as const, note: row.problem };
      if (already.has(`${prints[i].fingerprint}:${prints[i].ordinal}`)) {
        return { ...base, status: 'DUPLICATE' as const, decision: 'SKIP' as const, note: 'Already imported' };
      }
      if (opening && row.date! <= opening) {
        return { ...base, status: 'BEFORE_CUTOFF' as const, decision: 'SKIP' as const, note: `Included in the opening balance of ${opening}` };
      }
      const amount = new Prisma.Decimal(row.amount!);
      const match = candidates
        .filter((c) => c.amount.equals(amount) && days(c.date, row.date!) <= WINDOW)
        .sort((a, b) => days(a.date, row.date!) - days(b.date, row.date!))[0];
      if (match) {
        candidates.splice(candidates.indexOf(match), 1);
        return { ...base, status: 'MATCH' as const, decision: 'LINK' as const, matchEntryId: match.id, note: `Looks like your entry of ${match.date}` };
      }

      const out = amount.isNegative();
      const past = remembered.get(`${out ? '-' : '+'}${normalize(row.description)}`);
      const usable = (id: string | null | undefined) => (id && id !== accountId && named.some((a) => a.id === id) ? id : null);
      if (past && (usable(past.categoryId) || usable(past.otherAccountId))) {
        return { ...base, categoryId: usable(past.categoryId), otherAccountId: usable(past.otherAccountId), note: 'Same as last time' };
      }
      const text = row.description.toLowerCase();
      if (out && cash && /\batm\b|cash withdraw/.test(text)) return { ...base, otherAccountId: cash.id, note: 'Looks like a cash withdrawal' };
      if (out && /\b(charges?|fee|fed|wht|tax)\b/.test(text)) return { ...base, categoryId: byName('Bank charges')?.id ?? null, note: 'Looks like a bank charge' };
      if (!out && /\bsalary\b/.test(text)) return { ...base, categoryId: byName('Salary')?.id ?? null, note: 'Looks like salary' };
      return base;
    });
  }

  /** The date of the standing opening balance: everything up to it is already counted. */
  private async opening(tx: Tx, accountId: string): Promise<string | null> {
    const entry = await tx.journalEntry.findFirst({ where: { ...standing, type: 'OPENING', lines: { some: { accountId } } } });
    return entry ? toDay(entry.occurredOn) : null;
  }

  async list() {
    const batches = await this.db.importBatch.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, accountId: true, fileName: true, createdAt: true, rows: { select: { entryId: true, decision: true } } },
    });
    return batches.map(({ rows, ...b }) => ({
      ...b,
      rows: rows.length,
      saved: rows.filter((r) => r.entryId).length,
      waiting: rows.filter((r) => !r.entryId && r.decision !== 'SKIP').length,
    }));
  }

  async get(id: string) {
    const batch = await this.batch(id);
    const rows = await this.db.importRow.findMany({ where: { batchId: id }, orderBy: { line: 'asc' } });
    const account = await this.account(batch.accountId);
    const openingDate = await this.opening(this.db, batch.accountId);
    const table = batch.table as Table;
    const mapping = batch.mapping as unknown as Mapping;
    const ends = rows.length ? statementEnds(readRows(table, mapping)) : null;
    const pending = rows.filter((r) => !r.entryId && r.decision !== 'SKIP');
    return {
      id: batch.id,
      accountId: batch.accountId,
      accountName: account.name,
      fileName: batch.fileName,
      mapping,
      sample: table.slice(0, mapping.headerRow + 6),
      openingDate,
      /** Suggestions read from the file's balance column. Nothing is recorded unless you choose to. */
      suggestedOpening: openingDate ? null : (ends?.opening ?? null),
      statementClosing: ends?.closing ?? null,
      summary: {
        total: rows.length,
        toImport: pending.filter((r) => r.decision === 'IMPORT').length,
        toLink: pending.filter((r) => r.decision === 'LINK').length,
        needCategory: pending.filter((r) => r.decision === 'IMPORT' && !r.categoryId && !r.otherAccountId).length,
        saved: rows.filter((r) => r.entryId).length,
        skipped: rows.filter((r) => !r.entryId && r.decision === 'SKIP').length,
        duplicates: rows.filter((r) => r.status === 'DUPLICATE').length,
        beforeCutoff: rows.filter((r) => r.status === 'BEFORE_CUTOFF').length,
        unreadable: rows.filter((r) => r.status === 'INVALID').length,
      },
      rows: rows.map((r) => ({
        id: r.id,
        line: r.line,
        date: r.date ? toDay(r.date) : null,
        description: r.description,
        amount: r.amount?.toFixed(2) ?? null,
        status: r.status,
        decision: r.decision,
        categoryId: r.categoryId,
        otherAccountId: r.otherAccountId,
        matchEntryId: r.matchEntryId,
        note: r.note,
        saved: Boolean(r.entryId),
      })),
    };
  }

  async assign(id: string, input: AssignInput) {
    const batch = await this.batch(id);
    const open = await this.db.importRow.findMany({ where: { batchId: id, entryId: null } });
    const target = open.find((r) => r.id === input.rowId);
    if ((input.scope === 'ONE' || input.scope === 'SAME_DESCRIPTION') && !target) throw new NotFoundException('Row not found');

    const unassigned = (r: Row) => r.decision === 'IMPORT' && !r.categoryId && !r.otherAccountId && r.amount !== null;
    const chosen =
      input.scope === 'ONE'
        ? [target!]
        : input.scope === 'SAME_DESCRIPTION'
          ? open.filter((r) => r.status === 'NEW' && normalize(r.description) === normalize(target!.description)
              && r.amount?.isNegative() === target!.amount?.isNegative())
          : open.filter((r) => unassigned(r) && r.amount!.isNegative() === (input.scope === 'ALL_UNASSIGNED_OUT'));
    if (input.scope === 'SAME_DESCRIPTION' && !chosen.some((r) => r.id === target!.id)) chosen.push(target!);

    if (input.categoryId && input.otherAccountId) throw new BadRequestException('Choose a category or another account, not both');
    let categoryType: string | null = null;
    if (input.categoryId) {
      const category = await this.db.ledgerAccount.findUnique({ where: { id: input.categoryId } });
      if (category?.type !== 'INCOME' && category?.type !== 'EXPENSE') throw new BadRequestException('Unknown category');
      categoryType = category.type;
      if (categoryType === 'INCOME' && chosen.some((r) => r.amount?.isNegative())) {
        throw new BadRequestException('Money going out needs an expense category');
      }
    }
    if (input.otherAccountId) {
      const other = await this.db.ledgerAccount.findUnique({ where: { id: input.otherAccountId } });
      if (!other || (other.type !== 'ASSET' && other.type !== 'LIABILITY') || other.kind === 'COMMITTEE' || other.id === batch.accountId) {
        throw new BadRequestException('Choose a different account of your own');
      }
    }
    for (const r of chosen) {
      if (input.decision && input.decision !== 'SKIP' && (r.status === 'INVALID' || r.status === 'BEFORE_CUTOFF')) {
        throw new BadRequestException('This row cannot be imported');
      }
      if (input.decision === 'LINK' && !r.matchEntryId) throw new BadRequestException('There is no matching entry to link');
    }
    const assigning = input.categoryId || input.otherAccountId;
    await this.db.importRow.updateMany({
      where: { id: { in: chosen.map((r) => r.id) }, entryId: null },
      data: {
        ...(input.decision && { decision: input.decision }),
        ...(assigning && { categoryId: input.categoryId ?? null, otherAccountId: input.otherAccountId ?? null }),
      },
    });
    return this.get(id);
  }

  private lines(account: rules.AccountRef, other: rules.AccountRef, amount: Prisma.Decimal) {
    const out = amount.isNegative();
    const value = amount.abs().toFixed(2);
    if (other.type === 'INCOME') return { type: 'INCOME' as const, lines: rules.incomeLines(account, other, value) };
    if (other.type === 'EXPENSE') {
      return out
        ? { type: 'EXPENSE' as const, lines: rules.expenseLines(account, other, value) }
        : { type: 'REFUND' as const, lines: rules.refundLines(account, other, value) };
    }
    return { type: 'TRANSFER' as const, lines: out ? rules.transferLines(account, other, value) : rules.transferLines(other, account, value) };
  }

  /** One row, one atomic transaction. The duplicate and cut-off checks are repeated under a lock. */
  private async post(row: Row) {
    await this.ledger.post(`import-${row.id}`, { row: row.id }, async (tx) => {
      await this.ledger.lock(tx, row.accountId);
      const date = toDay(row.date!);
      const opening = await this.opening(tx, row.accountId);
      if (opening && date <= opening) throw new ConflictException(`Included in the opening balance of ${opening}`);
      const twins = await tx.importRow.findMany({
        where: { accountId: row.accountId, fingerprint: row.fingerprint, ordinal: row.ordinal, entryId: { not: null } },
      });
      if (twins.length && (await tx.journalEntry.count({ where: { ...standing, id: { in: twins.map((t) => t.entryId!) } } }))) {
        throw new ConflictException('Already imported');
      }
      const account = await this.ledger.account(tx, row.accountId);
      const other = await this.ledger.account(tx, (row.categoryId ?? row.otherAccountId)!);
      return {
        ...this.lines(account, other, row.amount!),
        occurredOn: date,
        description: row.description,
        notes: row.reference ? `Ref ${row.reference}` : undefined,
        after: (entryId) => tx.importRow.update({ where: { id: row.id }, data: { entryId } }),
      };
    });
  }

  private async link(row: Row) {
    await this.db.$transaction(async (tx) => {
      await this.ledger.lock(tx, row.accountId);
      const entry = await tx.journalEntry.findFirst({ where: { ...standing, id: row.matchEntryId! } });
      if (!entry) throw new ConflictException('The matching entry no longer stands');
      const claimed = await tx.importRow.count({ where: { accountId: row.accountId, entryId: entry.id } });
      if (claimed) throw new ConflictException('The matching entry is already linked to another line');
      await tx.importRow.update({ where: { id: row.id }, data: { entryId: entry.id } });
      await this.audit.record(tx, 'import.link', 'ImportRow', row.id);
    });
  }

  /** Saves the next few rows. Call again while `remaining` is above zero. */
  async confirm(id: string) {
    await this.batch(id);
    const waiting = await this.db.importRow.findMany({
      where: { batchId: id, entryId: null, decision: { not: 'SKIP' } },
      orderBy: [{ date: 'asc' }, { line: 'asc' }],
    });
    if (waiting.some((r) => r.decision === 'IMPORT' && !r.categoryId && !r.otherAccountId)) {
      throw new ConflictException('Some rows still need a category or account');
    }
    let posted = 0;
    let linked = 0;
    const failed: { line: number; reason: string }[] = [];
    for (const row of waiting.slice(0, CHUNK)) {
      try {
        if (row.decision === 'LINK') { await this.link(row); linked++; }
        else { await this.post(row); posted++; }
      } catch (e) {
        const expected = e instanceof ConflictException || e instanceof BadRequestException || e instanceof rules.PostingError;
        if (!expected) throw e;
        const reason = (e as Error).message;
        failed.push({ line: row.line, reason });
        const duplicate = reason === 'Already imported';
        await this.db.importRow.update({ where: { id: row.id }, data: { decision: 'SKIP', note: reason, ...(duplicate && { status: 'DUPLICATE' }) } });
      }
    }
    const remaining = await this.db.importRow.count({ where: { batchId: id, entryId: null, decision: { not: 'SKIP' } } });
    return { posted, linked, failed, remaining };
  }

  /** Reverses what this import posted, a few at a time. Linked entries you made yourself stay. */
  async undo(id: string) {
    await this.batch(id);
    const rows = await this.db.importRow.findMany({ where: { batchId: id, decision: 'IMPORT', entryId: { not: null } } });
    const live = await this.db.journalEntry.findMany({ where: { ...standing, id: { in: rows.map((r) => r.entryId!) } }, select: { id: true } });
    for (const entry of live.slice(0, CHUNK)) {
      await this.ledger.reverse(entry.id, { reason: 'Import undone' }, `import-undo-${entry.id}`);
    }
    return { reversed: Math.min(live.length, CHUNK), remaining: Math.max(live.length - CHUNK, 0) };
  }

  /** Throws away an upload nothing was saved from. */
  async discard(id: string) {
    await this.batch(id);
    await this.db.$transaction(async (tx) => {
      if (await tx.importRow.count({ where: { batchId: id, entryId: { not: null } } })) {
        throw new ConflictException('Entries were saved from this import, so its record is kept');
      }
      await tx.importRow.deleteMany({ where: { batchId: id } });
      await tx.importBatch.delete({ where: { id } });
      await this.audit.record(tx, 'import.discard', 'ImportBatch', id);
    });
  }
}

@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportsService) {}

  @Get()
  list() {
    return this.imports.list();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.imports.get(id);
  }

  @Post()
  upload(@Body(new ZodPipe(importUploadSchema)) body: ImportUpload) {
    return this.imports.upload(body);
  }

  @Put(':id/mapping')
  map(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(mappingSchema)) body: MappingInput) {
    return this.imports.map(id, body);
  }

  @Patch(':id/rows')
  assign(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(assignSchema)) body: AssignInput) {
    return this.imports.assign(id, body);
  }

  @Post(':id/confirm')
  @HttpCode(200)
  confirm(@Param('id', ParseUUIDPipe) id: string) {
    return this.imports.confirm(id);
  }

  @Post(':id/undo')
  @HttpCode(200)
  undo(@Param('id', ParseUUIDPipe) id: string) {
    return this.imports.undo(id);
  }

  @Delete(':id')
  @HttpCode(204)
  discard(@Param('id', ParseUUIDPipe) id: string) {
    return this.imports.discard(id);
  }
}
