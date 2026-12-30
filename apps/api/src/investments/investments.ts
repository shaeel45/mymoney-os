import { BadRequestException, Body, ConflictException, Controller, Get, Headers, Injectable, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import {
  contributeSchema, investmentIncomeSchema, investmentSchema, redeemSchema, updateInvestmentSchema, valuationSchema,
  type Contribute, type InvestmentIncome, type InvestmentInput, type Redeem, type UpdateInvestment, type Valuation,
} from '@mymoney/contracts';
import { AuditService } from '../audit/audit.service';
import { todayInKarachi, toDate, toDay } from '../common/dates';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import * as rules from '../ledger/posting-rules';
import { LedgerService, type Tx } from '../ledger/ledger.service';
import { requireKey } from '../ledger/transactions.controller';

const zero = () => new Prisma.Decimal(0);

@Injectable()
export class InvestmentsService {
  constructor(
    private readonly db: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  /**
   * bookValue: what the ledger holds (cost). value: latest valuation plus money moved since.
   * unrealized: value - bookValue. It is never posted to the ledger.
   */
  async list() {
    const today = todayInKarachi();
    const investments = await this.db.investment.findMany({ include: { valuations: true, events: true } });
    const accountIds = investments.map((i) => i.accountId);
    const [accounts, lines, eventEntries] = await Promise.all([
      this.db.ledgerAccount.findMany({ where: { id: { in: accountIds } } }),
      this.db.journalLine.findMany({
        where: { accountId: { in: accountIds } },
        include: { entry: { select: { type: true, occurredOn: true, reversedBy: { select: { id: true } } } } },
      }),
      this.db.journalEntry.findMany({
        where: { id: { in: investments.flatMap((i) => i.events.map((e) => e.entryId)) }, reversedBy: { is: null } },
        include: { lines: { include: { account: { select: { type: true, name: true } } } } },
      }),
    ]);
    const standing = new Map(eventEntries.map((e) => [e.id, e]));

    return investments
      .map((inv) => {
        const account = accounts.find((a) => a.id === inv.accountId)!;
        let book = zero(), invested = zero(), withdrawn = zero();
        const mine = lines.filter((l) => l.accountId === inv.accountId);
        for (const l of mine) {
          const signed = l.side === 'DEBIT' ? l.amount : l.amount.negated();
          book = book.plus(signed);
          if (l.entry.type === 'REVERSAL' || l.entry.reversedBy) continue;
          if (l.side === 'DEBIT') invested = invested.plus(l.amount);
          else withdrawn = withdrawn.plus(l.amount);
        }

        let realized = zero(), profit = zero(), interest = zero();
        for (const event of inv.events) {
          const entry = standing.get(event.entryId);
          if (!entry) continue;
          for (const l of entry.lines) {
            if (l.account.type !== 'INCOME' && l.account.type !== 'EXPENSE') continue;
            const gain = l.side === 'CREDIT' ? l.amount : l.amount.negated();
            if (event.kind === 'REDEMPTION') realized = realized.plus(gain);
            else if (event.kind === 'INCOME') {
              if (l.account.name === 'Interest income') interest = interest.plus(gain);
              else profit = profit.plus(gain);
            }
          }
        }

        const latest = inv.valuations.filter((v) => toDay(v.asOf) <= today).sort((a, b) => b.asOf.getTime() - a.asOf.getTime())[0];
        let unrealized = zero();
        let stale = false;
        if (latest) {
          const asOf = toDay(latest.asOf);
          const bookThen = mine
            .filter((l) => toDay(l.entry.occurredOn) <= asOf)
            .reduce((s, l) => s.plus(l.side === 'DEBIT' ? l.amount : l.amount.negated()), zero());
          stale = !bookThen.equals(book);
          if (!book.isZero()) unrealized = latest.value.minus(bookThen);
        }

        return {
          id: inv.id,
          accountId: inv.accountId,
          name: account.name,
          category: inv.category,
          compliance: inv.compliance,
          maturityOn: inv.maturityOn ? toDay(inv.maturityOn) : null,
          invested: invested.toFixed(2),
          withdrawn: withdrawn.toFixed(2),
          bookValue: book.toFixed(2),
          value: book.plus(unrealized).toFixed(2),
          unrealized: unrealized.toFixed(2),
          realized: realized.toFixed(2),
          profitReceived: profit.toFixed(2),
          interestReceived: interest.toFixed(2),
          valuedOn: latest ? toDay(latest.asOf) : null,
          valuationStale: stale,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async get(id: string) {
    const item = (await this.list()).find((i) => i.id === id);
    if (!item) throw new NotFoundException('Investment not found');
    const valuations = await this.db.valuation.findMany({ where: { investmentId: id }, orderBy: { asOf: 'desc' }, take: 50 });
    return { ...item, valuations: valuations.map((v) => ({ asOf: toDay(v.asOf), value: v.value.toFixed(2) })) };
  }

  async create(input: InvestmentInput) {
    const id = await this.db.$transaction(async (tx) => {
      const account = await tx.ledgerAccount.create({ data: { name: input.name, type: 'ASSET', kind: 'INVESTMENT' } });
      const investment = await tx.investment.create({
        data: {
          accountId: account.id, category: input.category, compliance: input.compliance,
          maturityOn: input.maturityOn ? toDate(input.maturityOn) : null,
        },
      });
      await this.audit.record(tx, 'investment.create', 'Investment', investment.id);
      return investment.id;
    });
    return this.get(id);
  }

  async update(id: string, input: UpdateInvestment) {
    const maturityOn = input.maturityOn === undefined ? undefined : input.maturityOn === null ? null : toDate(input.maturityOn);
    await this.db.$transaction(async (tx) => {
      await tx.investment.update({ where: { id }, data: { category: input.category, compliance: input.compliance, maturityOn } });
      await this.audit.record(tx, 'investment.update', 'Investment', id);
    });
    return this.get(id);
  }

  async value(id: string, input: Valuation) {
    if (input.asOf > todayInKarachi()) throw new BadRequestException('A valuation cannot be dated in the future');
    await this.find(this.db, id);
    const key = { investmentId: id, asOf: toDate(input.asOf) };
    await this.db.$transaction(async (tx) => {
      await tx.valuation.upsert({ where: { investmentId_asOf: key }, create: { ...key, value: input.value }, update: { value: input.value } });
      await this.audit.record(tx, 'investment.value', 'Investment', id);
    });
    return this.get(id);
  }

  private async find(tx: Tx, id: string) {
    const investment = await tx.investment.findUnique({ where: { id } });
    if (!investment) throw new NotFoundException('Investment not found');
    return investment;
  }

  private async wrap<T>(build: () => Promise<T>): Promise<T> {
    try {
      return await build();
    } catch (e) {
      if (e instanceof rules.PostingError) throw new BadRequestException(e.message);
      throw e;
    }
  }

  contribute(id: string, input: Contribute, key: string) {
    return this.ledger.post(key, { contribute: id, ...input }, (tx) => this.wrap(async () => {
      const investment = await this.find(tx, id);
      return {
        type: 'TRANSFER',
        occurredOn: input.occurredOn,
        description: 'Investment contribution',
        lines: rules.transferLines(
          await this.ledger.account(tx, input.accountId), await this.ledger.account(tx, investment.accountId), input.amount),
        after: (entryId) => tx.investmentEvent.create({ data: { investmentId: id, entryId, kind: 'CONTRIBUTION' } }),
      };
    }));
  }

  /** Money back from an investment: `cost` is the part of the principal returned, the rest is gain or loss. */
  redeem(id: string, input: Redeem, key: string) {
    return this.ledger.post(key, { redeem: id, ...input }, (tx) => this.wrap(async () => {
      const investment = await this.find(tx, id);
      await this.ledger.lock(tx, investment.accountId);
      const bank = await this.ledger.account(tx, input.accountId);
      const holding = await this.ledger.account(tx, investment.accountId);
      const held = (await tx.journalLine.findMany({ where: { accountId: holding.id } }))
        .reduce((s, l) => s.plus(l.side === 'DEBIT' ? l.amount : l.amount.negated()), zero());
      const cost = new Prisma.Decimal(input.cost);
      const proceeds = new Prisma.Decimal(input.proceeds);
      if (cost.greaterThan(held)) throw new ConflictException(`Only ${held.toFixed(2)} of principal is invested here`);
      if (bank.type !== 'ASSET' || bank.id === holding.id) throw new BadRequestException('Choose the account that received the money');

      const lines: rules.Line[] = [
        { accountId: bank.id, side: 'DEBIT', amount: proceeds.toFixed(2) },
        { accountId: holding.id, side: 'CREDIT', amount: cost.toFixed(2) },
      ];
      const difference = proceeds.minus(cost);
      if (difference.greaterThan(0)) {
        const gain = await this.ledger.category(tx, 'INCOME', 'Realized investment gain');
        lines.push({ accountId: gain.id, side: 'CREDIT', amount: difference.toFixed(2) });
      } else if (difference.lessThan(0)) {
        const loss = await this.ledger.category(tx, 'EXPENSE', 'Realized investment loss');
        lines.push({ accountId: loss.id, side: 'DEBIT', amount: difference.negated().toFixed(2) });
      }
      return {
        type: 'TRANSFER',
        occurredOn: input.occurredOn,
        description: 'Investment withdrawal',
        lines,
        after: (entryId) => tx.investmentEvent.create({ data: { investmentId: id, entryId, kind: 'REDEMPTION' } }),
      };
    }));
  }

  /** Profit or interest paid out. Interest is kept in its own category. */
  income(id: string, input: InvestmentIncome, key: string) {
    return this.ledger.post(key, { income: id, ...input }, (tx) => this.wrap(async () => {
      await this.find(tx, id);
      const name = input.kind === 'INTEREST' ? 'Interest income' : 'Investment profit';
      return {
        type: 'INCOME',
        occurredOn: input.occurredOn,
        description: name,
        lines: rules.incomeLines(
          await this.ledger.account(tx, input.accountId), await this.ledger.category(tx, 'INCOME', name), input.amount),
        after: (entryId) => tx.investmentEvent.create({ data: { investmentId: id, entryId, kind: 'INCOME' } }),
      };
    }));
  }
}

@Controller('investments')
export class InvestmentsController {
  constructor(private readonly investments: InvestmentsService) {}

  @Get()
  list() {
    return this.investments.list();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.investments.get(id);
  }

  @Post()
  create(@Body(new ZodPipe(investmentSchema)) body: InvestmentInput) {
    return this.investments.create(body);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateInvestmentSchema)) body: UpdateInvestment) {
    return this.investments.update(id, body);
  }

  @Put(':id/valuations')
  value(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(valuationSchema)) body: Valuation) {
    return this.investments.value(id, body);
  }

  @Post(':id/contribute')
  contribute(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(contributeSchema)) body: Contribute, @Headers('idempotency-key') key?: string) {
    return this.investments.contribute(id, body, requireKey(key));
  }

  @Post(':id/redeem')
  redeem(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(redeemSchema)) body: Redeem, @Headers('idempotency-key') key?: string) {
    return this.investments.redeem(id, body, requireKey(key));
  }

  @Post(':id/income')
  income(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(investmentIncomeSchema)) body: InvestmentIncome, @Headers('idempotency-key') key?: string) {
    return this.investments.income(id, body, requireKey(key));
  }
}
