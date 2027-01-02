import { BadRequestException, Body, ConflictException, Controller, Get, Headers, HttpCode, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  confirmSuggestionSchema, mergeTransferSchema, monthlyReportSchema, notificationsSchema, receiptSchema,
  type ConfirmSuggestion, type MergeTransfer, type NotificationsInput, type ReceiptInput,
} from '@mymoney/contracts';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { DeviceTokenAllowed } from '../auth/auth.guard';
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
import { analyzeNotification, keywordCategory, mask, parseReceipt, type ParsedNotification } from './parsing';
import { sourceForPackage } from './sources';

const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const BUCKET_MS = 60_000;
const PAIR_WINDOW_MS = 5 * 60_000;
type NewSuggestion = Prisma.SuggestionUncheckedCreateInput;
type NotificationItem = NotificationsInput['items'][number];
type IngestOutcome = 'posted' | 'review' | 'repeated' | 'ignored';

type TransferPeer =
  | { kind: 'linked'; entryId: string }
  | { kind: 'entry'; entryId: string; suggestionId: string; fingerprint: string; accountId: string; accountName: string };

@Injectable()
export class AutomationService {
  constructor(
    private readonly db: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  /** What you chose for the same description before, else a keyword rule. */
  async categorize(description: string, moneyIn: boolean, context = description) {
    const type = moneyIn ? 'INCOME' : 'EXPENSE';
    const wanted = normalize(description);
    if (wanted) {
      const recent = await this.db.journalEntry.findMany({
        where: { reversedBy: { is: null }, type },
        include: { lines: { include: { account: { select: { id: true, type: true, archivedAt: true } } } }, counterparty: true },
        orderBy: [{ occurredOn: 'desc' }, { postedAt: 'desc' }],
        take: 500,
      });
      const match = recent.find((e) => {
        const counterparty = e.counterparty ? normalize(e.counterparty.name) : '';
        return normalize(e.description) === wanted || Boolean(counterparty && wanted.includes(counterparty));
      });
      const line = match?.lines.find((l) => l.account.type === type && !l.account.archivedAt);
      if (line) return { categoryId: line.account.id, reason: 'As last time' };
    }
    const name = keywordCategory(context || description, moneyIn);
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
    const result = { posted: 0, review: 0, repeated: 0, ignored: 0 };
    for (const item of input.items) result[await this.ingest(item)]++;
    return result;
  }

  private async ingest(item: NotificationItem): Promise<IngestOutcome> {
    const analysis = analyzeNotification(item.title, item.text);
    if ('ignored' in analysis) return 'ignored';

    const source = sourceForPackage(item.app);
    const postedAt = new Date(item.postedAt);
    const occurredOn = todayInKarachi(postedAt);
    // Messages share one package, so keep different senders apart in the fingerprint.
    const sourceId = source
      ? (source.id === 'SMS' ? `SMS:${normalize(mask(item.title)).slice(0, 40)}` : source.id)
      : `app:${item.app}`;
    const parsed = 'review' in analysis ? null : analysis;
    const review = 'review' in analysis ? analysis : null;
    const fingerprint = parsed
      ? notificationFingerprint(sourceId, parsed, postedAt)
      : sha(`review|${sourceId}|${review!.detail}|${Math.floor(postedAt.getTime() / BUCKET_MS)}`);
    const moneyIn = parsed ? parsed.moneyIn : (review!.moneyIn ?? false);
    const description = parsed ? parsed.description : review!.description;
    const detail = parsed ? parsed.detail : review!.detail;
    const amount = parsed ? parsed.amount : review!.amount;
    const account = await this.captureAccount(item.accountId, moneyIn);
    const guess = await this.categorize(description, moneyIn, detail);

    let suggestion;
    try {
      suggestion = await this.db.suggestion.create({
        data: {
          source: 'NOTIFICATION',
          fingerprint,
          moneyIn,
          ...(amount && { amount }),
          occurredOn: toDate(occurredOn),
          description: description.slice(0, 200),
          detail: detail.slice(0, 300),
          accountId: account?.id ?? null,
          categoryId: guess?.categoryId ?? null,
          notifiedAt: postedAt,
        },
      });
    } catch (e) {
      if (isUniqueViolation(e)) return 'repeated';
      throw e;
    }

    // An unknown app, a message the parser could not read with certainty, or an unusable
    // account mapping is kept in Review Inbox. Nothing is posted from it automatically.
    if (!parsed || !source || !account) return 'review';

    try {
      await this.autoPost(suggestion.id, item, parsed, account.id, postedAt, occurredOn, fingerprint);
      return 'posted';
    } catch (e) {
      // A stale account or category, or a race with a pairing, leaves the item for the owner to review.
      if (e instanceof BadRequestException || e instanceof ConflictException) return 'review';
      throw e;
    }
  }

  /** The mapped account must exist, be active and be usable for this direction on the balance sheet. */
  private async captureAccount(accountId: string | undefined, moneyIn: boolean) {
    if (!accountId) return null;
    const account = await this.db.ledgerAccount.findUnique({
      where: { id: accountId },
      select: { id: true, type: true, kind: true, archivedAt: true },
    });
    if (!account || account.kind === 'SYSTEM' || account.archivedAt) return null;
    if (account.type !== 'ASSET' && account.type !== 'LIABILITY') return null;
    if (moneyIn && account.type !== 'ASSET') return null;
    return account;
  }

  private async autoPost(
    suggestionId: string,
    item: NotificationItem,
    parsed: ParsedNotification,
    accountId: string,
    postedAt: Date,
    occurredOn: string,
    fingerprint: string,
  ) {
    const peer = await this.findTransferPeer({
      amount: parsed.amount,
      direction: parsed.direction,
      accountId,
      postedAt,
      fingerprint,
    });

    if (peer?.kind === 'linked') {
      await this.db.suggestion.update({
        where: { id: suggestionId },
        data: { status: 'CONFIRMED', entryId: peer.entryId, categoryId: null },
      });
      return;
    }

    if (peer?.kind === 'entry') {
      const fromAccountId = parsed.direction === 'debit' ? accountId : peer.accountId;
      const toAccountId = parsed.direction === 'credit' ? accountId : peer.accountId;
      const current = await this.db.ledgerAccount.findUnique({ where: { id: accountId }, select: { name: true } });
      if (current) {
        const fromName = parsed.direction === 'debit' ? current.name : peer.accountName;
        const toName = parsed.direction === 'credit' ? current.name : peer.accountName;
        const key = `transfer:${[peer.fingerprint, fingerprint].sort().join(':')}`;
        try {
          const replaced = await this.ledger.replaceWithTransfer(
            {
              previousEntryId: peer.entryId,
              fromAccountId,
              toAccountId,
              amount: parsed.amount,
              occurredOn,
              description: `Transfer: ${fromName} → ${toName}`,
            },
            key,
            async (tx, entryId) => {
              await tx.suggestion.update({
                where: { id: suggestionId },
                data: { status: 'CONFIRMED', entryId, categoryId: null },
              });
              await tx.suggestion.update({
                where: { id: peer.suggestionId },
                data: { entryId, categoryId: null, toAccountId: null },
              });
            },
          );
          if (!replaced.created) {
            await this.db.suggestion.updateMany({
              where: { id: suggestionId, status: 'PENDING' },
              data: { status: 'CONFIRMED', entryId: replaced.entry.id, categoryId: null },
            });
            await this.db.suggestion.updateMany({
              where: { id: peer.suggestionId },
              data: { entryId: replaced.entry.id, categoryId: null, toAccountId: null },
            });
          }
          return;
        } catch (e) {
          if (!(e instanceof BadRequestException || e instanceof ConflictException)) throw e;
        }
      }
    }

    if (parsed.selfTransferHint) {
      const other = await this.resolveOtherAccount(accountId, `${item.title} ${item.text}`);
      if (other) {
        const fromAccountId = parsed.direction === 'debit' ? accountId : other.id;
        const toAccountId = parsed.direction === 'credit' ? accountId : other.id;
        const { entry, created } = await this.ledger.postTracked(`notify:${fingerprint}`, { fingerprint }, async (tx) => {
          const from = await this.ledger.account(tx, fromAccountId);
          const to = await this.ledger.account(tx, toAccountId);
          return {
            type: 'TRANSFER' as const,
            occurredOn,
            description: `Transfer: ${from.name} → ${to.name}`,
            lines: rules.transferLines(from, to, parsed.amount),
            after: async (entryId) => {
              await tx.suggestion.update({
                where: { id: suggestionId },
                data: { status: 'CONFIRMED', entryId, categoryId: null },
              });
            },
          };
        });
        if (!created) {
          await this.db.suggestion.updateMany({
            where: { id: suggestionId, status: 'PENDING' },
            data: { status: 'CONFIRMED', entryId: entry.id, categoryId: null },
          });
        }
        return;
      }
    }

    const moneyIn = parsed.moneyIn;
    const type = moneyIn ? 'INCOME' : 'EXPENSE';
    const guess = await this.categorize(parsed.description, moneyIn, parsed.detail);
    const { entry, created } = await this.ledger.postTracked(`notify:${fingerprint}`, { fingerprint }, async (tx) => {
      const account = await this.ledger.account(tx, accountId);
      let category: Awaited<ReturnType<LedgerService['category']>> | null = null;
      if (guess?.categoryId) {
        const found = await tx.ledgerAccount.findUnique({ where: { id: guess.categoryId } });
        if (found && !found.archivedAt && found.kind !== 'SYSTEM' && found.type === type) category = found;
      }
      if (!category) category = await this.ledger.category(tx, type, 'Uncategorized');
      const lines = moneyIn
        ? rules.incomeLines(account, category, parsed.amount)
        : rules.expenseLines(account, category, parsed.amount);
      let counterpartyId: string | undefined;
      if (parsed.counterparty) {
        const person = await tx.counterparty.upsert({
          where: { name: parsed.counterparty },
          create: { name: parsed.counterparty },
          update: {},
        });
        counterpartyId = person.id;
      }
      return {
        type,
        occurredOn,
        description: parsed.description,
        counterpartyId,
        lines,
        after: async (entryId) => {
          await tx.suggestion.update({
            where: { id: suggestionId },
            data: { status: 'CONFIRMED', entryId, categoryId: category.id },
          });
        },
      };
    });
    if (!created) {
      await this.db.suggestion.updateMany({
        where: { id: suggestionId, status: 'PENDING' },
        data: { status: 'CONFIRMED', entryId: entry.id },
      });
    }
  }

  /** Finds the other side of a transfer within five minutes: either an entry to replace or a linked transfer. */
  private async findTransferPeer(input: {
    amount: string;
    direction: 'debit' | 'credit';
    accountId: string;
    postedAt: Date;
    fingerprint: string;
  }): Promise<TransferPeer | null> {
    const amount = new Prisma.Decimal(input.amount);
    const rows = await this.db.suggestion.findMany({
      where: {
        source: 'NOTIFICATION',
        status: 'CONFIRMED',
        entryId: { not: null },
        fingerprint: { not: input.fingerprint },
        accountId: { not: null },
        moneyIn: input.direction === 'debit',
        amount,
        notifiedAt: {
          gte: new Date(input.postedAt.getTime() - PAIR_WINDOW_MS),
          lte: new Date(input.postedAt.getTime() + PAIR_WINDOW_MS),
        },
      },
      orderBy: { notifiedAt: 'desc' },
      take: 10,
    });
    for (const row of rows) {
      if (!row.entryId || !row.accountId || row.accountId === input.accountId) continue;
      const entry = await this.db.journalEntry.findUnique({
        where: { id: row.entryId },
        include: {
          reversedBy: { select: { id: true } },
          lines: { include: { account: { select: { id: true, name: true, type: true, archivedAt: true } } } },
        },
      });
      if (!entry || entry.reversedBy) continue;

      if (entry.type === 'TRANSFER') {
        const debitSide = entry.lines.find((l) => l.side === 'DEBIT' && (l.account.type === 'ASSET' || l.account.type === 'LIABILITY'));
        const creditSide = entry.lines.find((l) => l.side === 'CREDIT' && (l.account.type === 'ASSET' || l.account.type === 'LIABILITY'));
        if (!debitSide || !creditSide) continue;
        // In a transfer the destination account is debited and the source account is credited.
        const expectedCurrent = input.direction === 'credit' ? debitSide.accountId : creditSide.accountId;
        const expectedPeer = input.direction === 'credit' ? creditSide.accountId : debitSide.accountId;
        if (expectedCurrent === input.accountId && expectedPeer === row.accountId
          && debitSide.amount.equals(amount) && creditSide.amount.equals(amount)) {
          return { kind: 'linked', entryId: entry.id };
        }
        continue;
      }

      const expectedType = input.direction === 'debit' ? 'INCOME' : 'EXPENSE';
      if (entry.type !== expectedType) continue;
      const expectedSide = expectedType === 'INCOME' ? 'DEBIT' : 'CREDIT';
      const own = entry.lines.find((l) => l.accountId === row.accountId && l.side === expectedSide
        && (l.account.type === 'ASSET' || l.account.type === 'LIABILITY'));
      if (!own || !own.amount.equals(amount) || own.account.archivedAt) continue;
      return {
        kind: 'entry',
        entryId: entry.id,
        suggestionId: row.id,
        fingerprint: row.fingerprint,
        accountId: row.accountId,
        accountName: own.account.name,
      };
    }
    return null;
  }

  /** Another one of your accounts whose name is mentioned in a self-transfer alert. */
  private async resolveOtherAccount(accountId: string, text: string) {
    const accounts = await this.db.ledgerAccount.findMany({
      where: { id: { not: accountId }, archivedAt: null, kind: { not: 'SYSTEM' }, type: { in: ['ASSET', 'LIABILITY'] } },
      select: { id: true, name: true },
    });
    const haystack = ` ${normalize(text)} `;
    let best: { id: string; name: string } | null = null;
    for (const account of accounts) {
      const name = normalize(account.name);
      if (name.length < 3 || !haystack.includes(` ${name} `)) continue;
      if (!best || name.length > normalize(best.name).length) best = account;
    }
    return best;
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

/** Bank ref ID when present, otherwise the source, direction, amount and minute bucket. */
export function notificationFingerprint(sourceId: string, parsed: ParsedNotification, postedAt: Date) {
  if (parsed.refId) return sha(`ref|${sourceId}|${parsed.refId.trim().toUpperCase()}`);
  return sha(`txn|${sourceId}|${parsed.direction}|${parsed.amount}|${Math.floor(postedAt.getTime() / BUCKET_MS)}`);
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
  @DeviceTokenAllowed()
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
