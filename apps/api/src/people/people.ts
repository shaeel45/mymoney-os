import { BadRequestException, Body, ConflictException, Controller, Get, Headers, Injectable, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { personActionSchema, personSchema, updatePersonSchema, type PersonAction, type UpdatePerson } from '@mymoney/contracts';
import { AccountsService } from '../accounts/accounts.service';
import { AuditService } from '../audit/audit.service';
import { toDate, toDay } from '../common/dates';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import * as rules from '../ledger/posting-rules';
import { LedgerService, type Tx } from '../ledger/ledger.service';
import { requireKey } from '../ledger/transactions.controller';

const TEXT = { LEND: 'Lent to', RECEIVE_REPAYMENT: 'Repayment from', BORROW: 'Borrowed from', REPAY: 'Repaid to' } as const;

@Injectable()
export class PeopleService {
  constructor(
    private readonly db: PrismaService,
    private readonly accounts: AccountsService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const [people, balances] = await Promise.all([
      this.db.person.findMany({ orderBy: { name: 'asc' } }),
      this.accounts.balances(),
    ]);
    const of = new Map(balances.map((b) => [b.id, b.balance]));
    return people.map((p) => ({
      id: p.id,
      name: p.name,
      receivableAccountId: p.receivableAccountId,
      payableAccountId: p.payableAccountId,
      owesYou: (p.receivableAccountId && of.get(p.receivableAccountId)) || '0.00',
      youOwe: (p.payableAccountId && of.get(p.payableAccountId)) || '0.00',
      lentDueOn: p.lentDueOn ? toDay(p.lentDueOn) : null,
      borrowedDueOn: p.borrowedDueOn ? toDay(p.borrowedDueOn) : null,
    }));
  }

  /** Loans and repayments, plus ordinary payments recorded against this name. */
  async get(id: string) {
    const person = (await this.list()).find((p) => p.id === id);
    if (!person) throw new NotFoundException('Person not found');
    const accountIds = [person.receivableAccountId, person.payableAccountId].filter((a): a is string => Boolean(a));
    const entries = await this.ledger.find({
      OR: [{ lines: { some: { accountId: { in: accountIds } } } }, { counterparty: { name: person.name } }],
    });
    return { ...person, entries };
  }

  async create(name: string) {
    const person = await this.db.$transaction(async (tx) => {
      const created = await tx.person.create({ data: { name } });
      await this.audit.record(tx, 'person.create', 'Person', created.id);
      return created;
    });
    return this.get(person.id);
  }

  async update(id: string, input: UpdatePerson) {
    const date = (v: string | null | undefined) => (v === undefined ? undefined : v === null ? null : toDate(v));
    await this.db.$transaction(async (tx) => {
      await tx.person.update({ where: { id }, data: { lentDueOn: date(input.lentDueOn), borrowedDueOn: date(input.borrowedDueOn) } });
      await this.audit.record(tx, 'person.update', 'Person', id);
    });
    return this.get(id);
  }

  private async loanAccount(tx: Tx, personId: string, lending: boolean) {
    const person = await tx.person.findUnique({ where: { id: personId } });
    if (!person) throw new NotFoundException('Person not found');
    const field = lending ? 'receivableAccountId' : 'payableAccountId';
    if (person[field]) return { person, account: await this.ledger.account(tx, person[field]) };
    const type = lending ? 'ASSET' : 'LIABILITY';
    let name = person.name;
    if (await tx.ledgerAccount.findUnique({ where: { type_name: { type, name } } })) name = `${person.name} (loan)`;
    const account = await tx.ledgerAccount.create({ data: { name, type, kind: lending ? 'RECEIVABLE' : 'PAYABLE' } });
    await tx.person.update({ where: { id: personId }, data: { [field]: account.id } });
    return { person, account };
  }

  act(id: string, input: PersonAction, key: string) {
    return this.ledger.post(key, { person: id, ...input }, async (tx) => {
      await this.ledger.lock(tx, id);
      const lending = input.action === 'LEND' || input.action === 'RECEIVE_REPAYMENT';
      const { person, account: loan } = await this.loanAccount(tx, id, lending);
      const money = await this.ledger.account(tx, input.accountId);
      if (money.type !== 'ASSET') throw new BadRequestException('Choose a bank, wallet or cash account');

      if (input.action === 'RECEIVE_REPAYMENT' || input.action === 'REPAY') {
        // Read inside this transaction: a second connection here could exhaust the pool.
        const outstanding = (await tx.journalLine.findMany({ where: { accountId: loan.id } })).reduce(
          (sum, l) => ((l.side === 'DEBIT') === lending ? sum.plus(l.amount) : sum.minus(l.amount)),
          new Prisma.Decimal(0),
        );
        if (outstanding.lessThan(input.amount)) {
          throw new ConflictException(`Only ${outstanding.toFixed(2)} is outstanding`);
        }
      }
      // Money leaves your account when you lend or repay, and arrives when you borrow or are repaid.
      const paying = input.action === 'LEND' || input.action === 'REPAY';
      try {
        return {
          type: 'TRANSFER',
          occurredOn: input.occurredOn,
          description: `${TEXT[input.action]} ${person.name}`,
          lines: paying ? rules.transferLines(money, loan, input.amount) : rules.transferLines(loan, money, input.amount),
        };
      } catch (e) {
        if (e instanceof rules.PostingError) throw new BadRequestException(e.message);
        throw e;
      }
    });
  }
}

@Controller('people')
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get()
  list() {
    return this.people.list();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.people.get(id);
  }

  @Post()
  create(@Body(new ZodPipe(personSchema)) body: { name: string }) {
    return this.people.create(body.name);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updatePersonSchema)) body: UpdatePerson) {
    return this.people.update(id, body);
  }

  @Post(':id/actions')
  act(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(personActionSchema)) body: PersonAction, @Headers('idempotency-key') key?: string) {
    return this.people.act(id, body, requireKey(key));
  }
}
