import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { CreateTransaction, ListTransactions, OpeningBalance, ReverseTransaction } from '@mymoney/contracts';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { isUniqueViolation } from '../common/prisma-errors';
import { todayInKarachi, toDate, toDay } from '../common/dates';
import * as rules from './posting-rules';

export type Tx = Prisma.TransactionClient;
const INCLUDE = {
  lines: { include: { account: { select: { name: true, type: true } } } },
  counterparty: { select: { name: true } },
  reversedBy: { select: { id: true } },
} satisfies Prisma.JournalEntryInclude;
type Entry = Prisma.JournalEntryGetPayload<{ include: typeof INCLUDE }>;

export interface Draft {
  type: Prisma.JournalEntryCreateInput['type'];
  occurredOn: string;
  description: string;
  notes?: string;
  paymentMethod?: string;
  counterpartyId?: string;
  reversalOfId?: string;
  lines: rules.Line[];
  /** Runs in the same transaction, to link the entry to a budget item, committee and so on. */
  after?: (entryId: string) => Promise<unknown>;
}

export interface ReplaceWithTransferInput {
  previousEntryId: string;
  fromAccountId: string;
  toAccountId: string;
  amount: string;
  occurredOn: string;
  description: string;
}

const present = (e: Entry) => ({
  id: e.id,
  type: e.type,
  occurredOn: toDay(e.occurredOn),
  postedAt: e.postedAt,
  description: e.description,
  notes: e.notes,
  paymentMethod: e.paymentMethod,
  counterparty: e.counterparty?.name ?? null,
  reversalOfId: e.reversalOfId,
  reversedById: e.reversedBy?.id ?? null,
  lines: e.lines.map((l) => ({
    accountId: l.accountId,
    accountName: l.account.name,
    accountType: l.account.type,
    side: l.side,
    amount: l.amount.toFixed(2),
  })),
});

/** The only class that writes journal entries. */
@Injectable()
export class LedgerService {
  constructor(private readonly db: PrismaService, private readonly audit: AuditService) {}

  create(input: CreateTransaction, key: string) {
    return this.post(key, input, async (tx) => {
      const lines = await this.linesFor(tx, input);
      let counterpartyId: string | undefined;
      if (input.counterparty) {
        const person = await tx.counterparty.upsert({
          where: { name: input.counterparty },
          create: { name: input.counterparty },
          update: {},
        });
        counterpartyId = person.id;
      }
      return {
        type: input.type,
        occurredOn: input.occurredOn ?? todayInKarachi(),
        description: input.description,
        notes: input.notes,
        paymentMethod: input.paymentMethod,
        counterpartyId,
        lines,
      };
    });
  }

  openingBalance(accountId: string, input: OpeningBalance, key: string) {
    return this.post(key, { opening: accountId, ...input }, async (tx) => {
      const account = await this.account(tx, accountId);
      if (account.type !== 'ASSET' && account.type !== 'LIABILITY') {
        throw new BadRequestException('Only asset and liability accounts have opening balances');
      }
      // Serialize concurrent requests for the same account.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${accountId}))`;
      const existing = await tx.journalEntry.findFirst({
        where: { type: 'OPENING', reversedBy: { is: null }, lines: { some: { accountId } } },
      });
      if (existing) throw new ConflictException('This account already has an opening balance. Reverse it first.');
      const covered = await tx.journalEntry.count({
        where: {
          occurredOn: { lte: toDate(input.occurredOn) },
          type: { not: 'REVERSAL' },
          reversedBy: { is: null },
          lines: { some: { accountId } },
        },
      });
      if (covered) {
        throw new ConflictException(
          `This account already has ${covered} entries on or before ${input.occurredOn}; an opening balance for that date would count them twice.`,
        );
      }
      const equity = await this.systemAccount(tx, 'Opening balance equity');
      return {
        type: 'OPENING',
        occurredOn: input.occurredOn,
        description: 'Opening balance',
        lines: rules.adjustmentLines(account, equity, 'INCREASE', input.amount),
      };
    });
  }

  reverse(id: string, input: ReverseTransaction, key: string) {
    return this.post(key, { reverse: id, ...input }, async (tx) => {
      const original = await tx.journalEntry.findUnique({ where: { id }, include: { lines: true, reversedBy: true } });
      if (!original) throw new NotFoundException('Transaction not found');
      if (original.type === 'REVERSAL') throw new ConflictException('A reversal cannot be reversed');
      if (original.reversedBy) throw new ConflictException('This transaction is already reversed');
      // Undoing an installment after the payout would corrupt the committee position.
      const link = await tx.committeePayment.findUnique({ where: { entryId: id } });
      if (link) {
        // Committee entries are undone newest first: a payout depends on what was paid before it.
        await this.lock(tx, link.committeeId);
        const others = await tx.committeePayment.findMany({
          where: {
            committeeId: link.committeeId,
            entryId: { not: id },
            // An installment only depends on a payout; a payout depends on every installment.
            ...(link.number > 0 && { number: 0 }),
          },
        });
        const later = await tx.journalEntry.count({
          where: { id: { in: others.map((p) => p.entryId) }, reversedBy: { is: null }, postedAt: { gt: original.postedAt } },
        });
        if (later) throw new ConflictException('Reverse the later committee entries first');
      }
      return {
        type: 'REVERSAL',
        occurredOn: input.occurredOn ?? toDay(original.occurredOn),
        description: `Reversal: ${input.reason}`,
        counterpartyId: original.counterpartyId ?? undefined,
        reversalOfId: original.id,
        lines: rules.reverseLines(
          original.lines.map((l) => ({ accountId: l.accountId, side: l.side, amount: l.amount.toFixed(2) })),
        ),
      };
    });
  }

  async get(id: string) {
    const entry = await this.db.journalEntry.findUnique({ where: { id }, include: INCLUDE });
    if (!entry) throw new NotFoundException('Transaction not found');
    return present(entry);
  }

  async list(query: ListTransactions) {
    const entries = await this.db.journalEntry.findMany({
      where: {
        occurredOn: {
          gte: query.from ? toDate(query.from) : undefined,
          lte: query.to ? toDate(query.to) : undefined,
        },
        lines: query.accountId ? { some: { accountId: query.accountId } } : undefined,
      },
      include: INCLUDE,
      orderBy: [{ occurredOn: 'desc' }, { postedAt: 'desc' }, { id: 'desc' }],
      cursor: query.cursor ? { id: query.cursor } : undefined,
      skip: query.cursor ? 1 : 0,
      take: query.limit + 1,
    });
    const page = entries.slice(0, query.limit);
    return { items: page.map(present), nextCursor: entries.length > query.limit ? page[page.length - 1].id : null };
  }

  async updateNotes(id: string, notes: string | null) {
    await this.db.$transaction(async (tx) => {
      await tx.journalEntry.update({ where: { id }, data: { notes } });
      await this.audit.record(tx, 'transaction.notes', 'JournalEntry', id);
    });
    return this.get(id);
  }

  /** Atomic and idempotent: a repeated key returns the first result and posts nothing new. */
  async post(key: string, request: unknown, build: (tx: Tx) => Promise<Draft>) {
    return (await this.postTracked(key, request, build)).entry;
  }

  /** Like post(), and says whether this call created the entry or replayed an earlier one. */
  async postTracked(key: string, request: unknown, build: (tx: Tx) => Promise<Draft>) {
    const requestHash = createHash('sha256').update(JSON.stringify(request)).digest('hex');
    const replay = async () => {
      const found = await this.db.journalEntry.findUnique({ where: { idempotencyKey: key }, include: INCLUDE });
      if (found && found.requestHash !== requestHash) {
        throw new ConflictException('This Idempotency-Key was already used for a different request');
      }
      return found ? present(found) : null;
    };

    const earlier = await replay();
    if (earlier) return { entry: earlier, created: false };
    try {
      const entry = await this.db.$transaction(async (tx) => {
        const id = await this.write(tx, key, requestHash, await build(tx));
        return tx.journalEntry.findUniqueOrThrow({ where: { id }, include: INCLUDE });
      });
      return { entry: present(entry), created: true };
    } catch (e) {
      // Two identical requests can race; the loser returns the winner's result.
      if (isUniqueViolation(e) || e instanceof ConflictException) {
        const winner = await replay();
        if (winner) return { entry: winner, created: false };
      }
      if (e instanceof rules.PostingError) throw new BadRequestException(e.message);
      throw e;
    }
  }

  /** Reverses an earlier expense or income and posts one transfer, atomically. */
  async replaceWithTransfer(
    input: ReplaceWithTransferInput,
    key: string,
    after?: (tx: Tx, entryId: string) => Promise<unknown>,
  ) {
    return this.postTracked(key, { replace: input }, async (tx) => {
      await this.lock(tx, input.previousEntryId);
      const previous = await tx.journalEntry.findUnique({
        where: { id: input.previousEntryId },
        include: { lines: true, reversedBy: { select: { id: true } } },
      });
      if (!previous || previous.reversedBy || (previous.type !== 'EXPENSE' && previous.type !== 'INCOME')) {
        throw new ConflictException('The earlier entry can no longer be paired');
      }
      const matches = previous.type === 'EXPENSE'
        ? previous.lines.some((l) => l.accountId === input.fromAccountId && l.side === 'CREDIT' && l.amount.toFixed(2) === input.amount)
        : previous.lines.some((l) => l.accountId === input.toAccountId && l.side === 'DEBIT' && l.amount.toFixed(2) === input.amount);
      if (!matches || input.fromAccountId === input.toAccountId) {
        throw new ConflictException('These two alerts no longer match');
      }
      const reversalKey = `${key}-reverse`;
      await this.write(tx, reversalKey, reversalKey, {
        type: 'REVERSAL',
        occurredOn: toDay(previous.occurredOn),
        description: 'Reversal: paired as a transfer',
        reversalOfId: previous.id,
        lines: rules.reverseLines(previous.lines.map((l) => ({ accountId: l.accountId, side: l.side, amount: l.amount.toFixed(2) }))),
      });
      return {
        type: 'TRANSFER',
        occurredOn: input.occurredOn,
        description: input.description,
        lines: rules.transferLines(
          await this.account(tx, input.fromAccountId),
          await this.account(tx, input.toAccountId),
          input.amount,
        ),
        after: after ? (entryId) => after(tx, entryId) : undefined,
      };
    });
  }

  /** Replaces a matching expense and income on two of your accounts with one transfer, atomically. */
  mergeAsTransfer(expenseId: string, incomeId: string, key: string) {
    return this.post(key, { merge: [expenseId, incomeId] }, async (tx) => {
      await this.lock(tx, [expenseId, incomeId].sort().join());
      const load = (id: string) =>
        tx.journalEntry.findUnique({ where: { id }, include: { reversedBy: true, lines: { include: { account: true } } } });
      const [out, into] = [await load(expenseId), await load(incomeId)];
      if (!out || !into || out.type !== 'EXPENSE' || into.type !== 'INCOME' || out.reversedBy || into.reversedBy) {
        throw new ConflictException('These two entries can no longer be combined');
      }
      const own = (e: NonNullable<typeof out>) => e.lines.find((l) => l.account.type === 'ASSET' || l.account.type === 'LIABILITY')!;
      const [from, to] = [own(out), own(into)];
      if (from.accountId === to.accountId || !from.amount.equals(to.amount)) {
        throw new ConflictException('A transfer needs the same amount on two different accounts');
      }
      for (const original of [out, into]) {
        const reversalKey = `${key}-${original.id}`;
        await this.write(tx, reversalKey, reversalKey, {
          type: 'REVERSAL',
          occurredOn: toDay(original.occurredOn),
          description: 'Reversal: was a transfer',
          reversalOfId: original.id,
          lines: rules.reverseLines(original.lines.map((l) => ({ accountId: l.accountId, side: l.side, amount: l.amount.toFixed(2) }))),
        });
      }
      return {
        type: 'TRANSFER',
        occurredOn: toDay(out.occurredOn),
        description: out.description,
        lines: rules.transferLines(from.account, to.account, from.amount.toFixed(2)),
      };
    });
  }

  private async write(tx: Tx, key: string, requestHash: string, draft: Draft) {
    const { lines, occurredOn, after, ...data } = draft;
    const created = await tx.journalEntry.create({
      data: { ...data, occurredOn: toDate(occurredOn), idempotencyKey: key, requestHash },
    });
    await tx.journalLine.createMany({ data: lines.map((l) => ({ ...l, entryId: created.id })) });
    await after?.(created.id);
    await this.audit.record(tx, 'transaction.post', 'JournalEntry', created.id, { type: data.type });
    return created.id;
  }

  /** An opening position for an account created in the same transaction. */
  async openWithin(tx: Tx, accountId: string, amount: string, key: string) {
    const account = await this.account(tx, accountId);
    const equity = await this.systemAccount(tx, 'Opening balance equity');
    await this.write(tx, key, key, {
      type: 'OPENING',
      occurredOn: todayInKarachi(),
      description: 'Opening balance',
      lines: rules.adjustmentLines(account, equity, 'INCREASE', amount),
    });
  }

  /** Newest first, for screens that gather related entries. */
  async find(where: Prisma.JournalEntryWhereInput, take = 100) {
    const entries = await this.db.journalEntry.findMany({
      where, include: INCLUDE, take, orderBy: [{ occurredOn: 'desc' }, { postedAt: 'desc' }, { id: 'desc' }],
    });
    return entries.map(present);
  }

  private async linesFor(tx: Tx, input: CreateTransaction): Promise<rules.Line[]> {
    switch (input.type) {
      case 'INCOME':
        return rules.incomeLines(await this.account(tx, input.accountId), await this.account(tx, input.categoryId), input.amount);
      case 'EXPENSE':
        return rules.expenseLines(await this.account(tx, input.accountId), await this.account(tx, input.categoryId), input.amount);
      case 'REFUND':
        return rules.refundLines(await this.account(tx, input.accountId), await this.account(tx, input.categoryId), input.amount);
      case 'ADJUSTMENT':
        return rules.adjustmentLines(
          await this.account(tx, input.accountId),
          await this.systemAccount(tx, 'Balance adjustments'),
          input.direction,
          input.amount,
        );
      case 'TRANSFER': {
        if (Boolean(input.fee) !== Boolean(input.feeCategoryId)) {
          throw new BadRequestException('fee and feeCategoryId must be given together');
        }
        const fee = input.fee
          ? { amount: input.fee, category: await this.account(tx, input.feeCategoryId!) }
          : undefined;
        return rules.transferLines(
          await this.account(tx, input.fromAccountId),
          await this.account(tx, input.toAccountId),
          input.amount,
          fee,
        );
      }
    }
  }

  async account(tx: Tx, id: string) {
    const account = await tx.ledgerAccount.findUnique({ where: { id } });
    if (!account || account.kind === 'SYSTEM') throw new BadRequestException('Unknown account or category');
    if (account.archivedAt) throw new BadRequestException(`"${account.name}" is archived`);
    return account;
  }

  /** A built-in income or expense category, created the first time it is needed. */
  category(tx: Tx, type: 'INCOME' | 'EXPENSE', name: string) {
    return tx.ledgerAccount.upsert({ where: { type_name: { type, name } }, create: { name, type, kind: 'CATEGORY' }, update: {} });
  }

  /** Makes concurrent actions on the same item wait for each other. */
  async lock(tx: Tx, id: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
  }

  private systemAccount(tx: Tx, name: string) {
    return tx.ledgerAccount.upsert({
      where: { type_name: { type: 'EQUITY', name } },
      create: { name, type: 'EQUITY', kind: 'SYSTEM' },
      update: {},
    });
  }
}
