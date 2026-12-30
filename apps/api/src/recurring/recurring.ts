import { BadRequestException, Body, ConflictException, Controller, Get, Headers, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  recordOccurrenceSchema, recurringSchema, skipOccurrenceSchema, updateRecurringSchema,
  type RecordOccurrence, type RecurringInput, type UpdateRecurring,
} from '@mymoney/contracts';
import { AuditService } from '../audit/audit.service';
import { todayInKarachi, toDate, toDay } from '../common/dates';
import { dueDate, nextUnsettled } from '../common/schedule';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../database/prisma.service';
import * as rules from '../ledger/posting-rules';
import { LedgerService, type Tx } from '../ledger/ledger.service';
import { requireKey } from '../ledger/transactions.controller';

@Injectable()
export class RecurringService {
  constructor(
    private readonly db: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  /** A date counts as settled if it was skipped, or recorded by an entry that still stands. */
  private async settled(tx: Tx, ruleId: string) {
    const rows = await tx.occurrence.findMany({ where: { ruleId } });
    const reversed = await tx.journalEntry.findMany({
      where: { id: { in: rows.flatMap((r) => (r.entryId ? [r.entryId] : [])) }, reversedBy: { isNot: null } },
      select: { id: true },
    });
    const undone = new Set(reversed.map((e) => e.id));
    const standing = rows.filter((r) => !r.entryId || !undone.has(r.entryId));
    return new Map(standing.map((r) => [toDay(r.dueOn), r.entryId]));
  }

  async list() {
    const rows = await this.db.recurringRule.findMany({ orderBy: { name: 'asc' } });
    const today = todayInKarachi();
    return Promise.all(
      rows.map(async (r) => {
        const settled = await this.settled(this.db, r.id);
        const nextDueOn = nextUnsettled(toDay(r.startOn), r.frequency, new Set(settled.keys()));
        return {
          id: r.id, name: r.name, type: r.type, amount: r.amount.toFixed(2), accountId: r.accountId,
          toAccountId: r.toAccountId, categoryId: r.categoryId, isSalary: r.isSalary, frequency: r.frequency,
          startOn: toDay(r.startOn), active: r.active, nextDueOn,
          overdue: r.active && nextDueOn < today,
          history: [...settled].map(([dueOn, entryId]) => ({ dueOn, entryId })).sort((a, b) => b.dueOn.localeCompare(a.dueOn)).slice(0, 24),
        };
      }),
    );
  }

  private async lines(tx: Tx, r: { type: string; accountId: string; toAccountId?: string | null; categoryId?: string | null }, amount: string) {
    try {
      const account = await this.ledger.account(tx, r.accountId);
      if (r.type === 'TRANSFER') {
        if (!r.toAccountId || r.categoryId) throw new BadRequestException('A transfer needs a destination and no category');
        return rules.transferLines(account, await this.ledger.account(tx, r.toAccountId), amount);
      }
      if (!r.categoryId || r.toAccountId) throw new BadRequestException('Choose a category, not a destination account');
      const category = await this.ledger.account(tx, r.categoryId);
      return r.type === 'INCOME' ? rules.incomeLines(account, category, amount) : rules.expenseLines(account, category, amount);
    } catch (e) {
      if (e instanceof rules.PostingError) throw new BadRequestException(e.message);
      throw e;
    }
  }

  async create(input: RecurringInput) {
    if (input.isSalary && input.type !== 'INCOME') throw new BadRequestException('A salary is income');
    await this.db.$transaction(async (tx) => {
      await this.lines(tx, input, input.amount); // Fails now rather than on the due date.
      const rule = await tx.recurringRule.create({ data: { ...input, startOn: toDate(input.startOn) } });
      await this.audit.record(tx, 'recurring.create', 'RecurringRule', rule.id);
    });
    return this.list();
  }

  async update(id: string, input: UpdateRecurring) {
    await this.db.$transaction(async (tx) => {
      await tx.recurringRule.update({ where: { id }, data: input });
      await this.audit.record(tx, 'recurring.update', 'RecurringRule', id);
    });
    return this.list();
  }

  private async due(tx: Tx, id: string, dueOn: string) {
    await this.ledger.lock(tx, id);
    const rule = await tx.recurringRule.findUnique({ where: { id } });
    if (!rule) throw new NotFoundException('Recurring item not found');
    if (!rule.active) throw new ConflictException('This item is paused');
    const settled = new Set((await this.settled(tx, id)).keys());
    const next = nextUnsettled(toDay(rule.startOn), rule.frequency, settled);
    if (next !== dueOn) throw new ConflictException(`The next one due is ${next}`);
    return rule;
  }

  record(id: string, input: RecordOccurrence, key: string) {
    return this.ledger.post(key, { recurring: id, ...input }, async (tx) => {
      const rule = await this.due(tx, id, input.dueOn);
      const occurredOn = input.occurredOn ?? todayInKarachi();
      return {
        type: rule.type,
        occurredOn,
        description: rule.name,
        lines: await this.lines(tx, rule, input.amount ?? rule.amount.toFixed(2)),
        after: (entryId) => tx.occurrence.create({ data: { ruleId: id, dueOn: toDate(input.dueOn), entryId } }),
      };
    });
  }

  async skip(id: string, dueOn: string) {
    await this.db.$transaction(async (tx) => {
      await this.due(tx, id, dueOn);
      await tx.occurrence.create({ data: { ruleId: id, dueOn: toDate(dueOn) } });
      await this.audit.record(tx, 'recurring.skip', 'RecurringRule', id);
    });
  }

  /** The first salary date after today that has not already been received or skipped. */
  async nextSalaryAfter(today: string): Promise<string | null> {
    const salaries = await this.db.recurringRule.findMany({ where: { isSalary: true, active: true } });
    const dates = await Promise.all(
      salaries.map(async (r) => {
        const settled = await this.settled(this.db, r.id);
        for (let i = 0; ; i++) {
          const day = dueDate(toDay(r.startOn), r.frequency, i);
          if (day > today && !settled.has(day)) return day;
        }
      }),
    );
    return dates.sort()[0] ?? null;
  }

  settledDates(id: string) {
    return this.settled(this.db, id);
  }
}

@Controller('recurring')
export class RecurringController {
  constructor(private readonly recurring: RecurringService) {}

  @Get()
  list() {
    return this.recurring.list();
  }

  @Post()
  create(@Body(new ZodPipe(recurringSchema)) body: RecurringInput) {
    return this.recurring.create(body);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateRecurringSchema)) body: UpdateRecurring) {
    return this.recurring.update(id, body);
  }

  @Post(':id/record')
  record(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(recordOccurrenceSchema)) body: RecordOccurrence,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.recurring.record(id, body, requireKey(key));
  }

  @Post(':id/skip')
  @HttpCode(204)
  skip(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(skipOccurrenceSchema)) body: { dueOn: string }) {
    return this.recurring.skip(id, body.dueOn);
  }
}
