import { BadRequestException, Body, ConflictException, Controller, Get, Headers, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  confirmSuggestionSchema, mergeTransferSchema, monthlyReportSchema, notificationsSchema, receiptSchema,
  type ConfirmSuggestion, type MergeTransfer, type NotificationsInput, type ReceiptInput,
} from '@mymoney/contracts';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { todayInKarachi, toDate, toDay } from '../common/dates';
import { isUniqueViolation } from '../common/prisma-errors';
import { addDays } from '../common/schedule';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { normalize } from '../imports/statement';
import * as rules from '../ledger/posting-rules';
import { LedgerService } from '../ledger/ledger.service';
import { requireKey } from '../ledger/transactions.controller';
import { InsightsService } from './insights';
import { keywordCategory, mask, parseMessage, parseReceipt } from './parsing';

const sha = (v: string) => createHash('sha256').update(v).digest('hex');
type NewSuggestion = Prisma.SuggestionUncheckedCreateInput;

@Injectable()
export class AutomationService {
  constructor(
    private readonly db: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  /** What you chose for the same description before, else a keyword rule. */
  async categorize(description: string, moneyIn: boolean) {
    const type = moneyIn ? 'INCOME' : 'EXPENSE';
    const wanted = normalize(description);
    if (wanted) {
      const recent = await this.db.journalEntry.findMany({
        where: { reversedBy: { is: null }, type },
        include: { lines: { include: { account: { select: { id: true, type: true, archivedAt: true } } } }, counterparty: true },
        orderBy: [{ occurredOn: 'desc' }, { postedAt: 'desc' }],
        take: 500,
      });
      const match = recent.find((e) => normalize(e.description) === wanted
        || (e.counterparty && wanted.includes(normalize(e.counterparty.name))));
      const line = match?.lines.find((l) => l.account.type === type && !l.account.archivedAt);
      if (line) return { categoryId: line.account.id, reason: 'As last time' };
    }
    const name = keywordCategory(description, moneyIn);
    const account = name ? await this.db.ledgerAccount.findUnique({ where: { type_name: { type, name } } }) : null;
    return account && !account.archivedAt ? { categoryId: account.id, reason: 'Guessed from the words' } : null;
  }

  /** Stores it once; the same message or receipt again changes nothing. */
  async add(data: NewSuggestion) {
    try {
      return { created: true, suggestion: await this.db.suggestion.create({ data }) };
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      return { created: false, suggestion: await this.db.suggestion.findUniqueOrThrow({ where: { fingerprint: data.fingerprint } }) };
    }
  }

  async notifications(input: NotificationsInput) {
    let added = 0, repeated = 0, ignored = 0;
    for (const item of input.items) {
      const message = parseMessage(item.title, item.text);
      // Codes and passwords are dropped here and never stored.
      if ('ignored' in message) { ignored++; continue; }
      const guess = await this.categorize(message.description, message.moneyIn);
      const { created } = await this.add({
        source: 'NOTIFICATION',
        fingerprint: sha(`${item.app}|${message.detail}|${item.postedAt.slice(0, 16)}`),
        moneyIn: message.moneyIn,
        amount: message.amount,
        occurredOn: toDate(todayInKarachi(new Date(item.postedAt))),
        description: message.description,
        detail: message.detail,
        accountId: item.accountId,
        categoryId: guess?.categoryId,
      });
      if (created) added++;
      else repeated++;
    }
    return { added, repeated, ignored };
  }

  async receipt(input: ReceiptInput) {
    const found = parseReceipt(input.lines);
    const guess = await this.categorize(found.merchant, false);
    const { suggestion } = await this.add({
      source: 'RECEIPT',
      fingerprint: sha(`receipt|${input.lines.join('\n')}`),
      amount: found.amount,
      occurredOn: toDate(found.date && found.date <= todayInKarachi() ? found.date : todayInKarachi()),
      description: found.merchant,
      detail: mask(input.lines.join(' ')).slice(0, 300),
      categoryId: guess?.categoryId,
    });
    return { id: suggestion.id, status: suggestion.status, amount: suggestion.amount?.toFixed(2) ?? null };
  }

  async pending() {
    const rows = await this.db.suggestion.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'desc' }, take: 100 });
    return Promise.all(rows.map(async (s) => {
      const day = toDay(s.occurredOn);
      const twin = s.amount
        ? await this.db.journalEntry.findFirst({
            where: {
              reversedBy: { is: null }, type: { not: 'REVERSAL' },
              occurredOn: { gte: toDate(addDays(day, -2)), lte: toDate(addDays(day, 2)) },
              lines: { some: { amount: s.amount, account: { type: { in: ['ASSET', 'LIABILITY'] } }, ...(s.accountId && { accountId: s.accountId }) } },
            },
          })
        : null;
      return {
        id: s.id, source: s.source, moneyIn: s.moneyIn, amount: s.amount?.toFixed(2) ?? null, occurredOn: day,
        description: s.description, detail: s.detail, accountId: s.accountId, categoryId: s.categoryId, toAccountId: s.toAccountId,
        possibleDuplicate: twin ? `${twin.description} on ${toDay(twin.occurredOn)}` : null,
      };
    }));
  }

  confirm(id: string, input: ConfirmSuggestion, key: string) {
    return this.ledger.post(key, { suggestion: id, ...input }, async (tx) => {
      await this.ledger.lock(tx, id);
      const suggestion = await tx.suggestion.findUnique({ where: { id } });
      if (!suggestion) throw new NotFoundException('Suggestion not found');
      if (suggestion.status !== 'PENDING') throw new ConflictException('This suggestion was already dealt with');
      if (Boolean(input.categoryId) === Boolean(input.otherAccountId)) {
        throw new BadRequestException('Choose a category or another account');
      }
      const account = await this.ledger.account(tx, input.accountId);
      const other = await this.ledger.account(tx, (input.categoryId ?? input.otherAccountId)!);
      let entry;
      try {
        entry = rules.signedEntry(account, other, input.moneyIn, input.amount);
      } catch (e) {
        if (e instanceof rules.PostingError) throw new BadRequestException(e.message);
        throw e;
      }
      return {
        ...entry,
        occurredOn: input.occurredOn,
        description: input.description,
        after: (entryId) => tx.suggestion.update({ where: { id }, data: { status: 'CONFIRMED', entryId } }),
      };
    });
  }

  async reject(id: string) {
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.suggestion.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED' } });
      if (!count) throw new ConflictException('This suggestion was already dealt with');
      await this.audit.record(tx, 'suggestion.reject', 'Suggestion', id);
    });
  }
}

@Controller()
export class AutomationController {
  constructor(
    private readonly automation: AutomationService,
    private readonly insights: InsightsService,
    private readonly ledger: LedgerService,
  ) {}

  @Get('suggestions')
  pending() {
    return this.automation.pending();
  }

  @Post('suggestions/notifications')
  notifications(@Body(new ZodPipe(notificationsSchema)) body: NotificationsInput) {
    return this.automation.notifications(body);
  }

  @Post('suggestions/receipt')
  receipt(@Body(new ZodPipe(receiptSchema)) body: ReceiptInput) {
    return this.automation.receipt(body);
  }

  @Post('suggestions/:id/confirm')
  confirm(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(confirmSuggestionSchema)) body: ConfirmSuggestion, @Headers('idempotency-key') key?: string) {
    return this.automation.confirm(id, body, requireKey(key));
  }

  @Post('suggestions/:id/reject')
  @HttpCode(204)
  reject(@Param('id', ParseUUIDPipe) id: string) {
    return this.automation.reject(id);
  }

  @Get('reports/insights')
  month(@Query(new ZodPipe(monthlyReportSchema)) query: { month: string }) {
    return this.insights.month(query.month);
  }

  @Get('automation/hints')
  hints() {
    return this.insights.hints();
  }

  @Post('automation/merge-transfer')
  merge(@Body(new ZodPipe(mergeTransferSchema)) body: MergeTransfer, @Headers('idempotency-key') key?: string) {
    return this.ledger.mergeAsTransfer(body.expenseId, body.incomeId, requireKey(key));
  }
}
