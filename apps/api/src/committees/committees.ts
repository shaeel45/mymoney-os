import { BadRequestException, Body, ConflictException, Controller, Get, Headers, Injectable, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { committeeSchema, installmentSchema, payoutSchema, type CommitteeInput, type Installment, type Payout } from '@mymoney/contracts';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { toDate, toDay } from '../common/dates';
import { dueDate } from '../common/schedule';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type * as rules from '../ledger/posting-rules';
import { LedgerService, type Tx } from '../ledger/ledger.service';
import { requireKey } from '../ledger/transactions.controller';

const zero = () => new Prisma.Decimal(0);

/**
 * Contributions before your turn are money the committee owes you (receivable).
 * After your payout, the installments still to pay are money you owe (payable).
 */
@Injectable()
export class CommitteesService {
  constructor(
    private readonly db: PrismaService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
  ) {}

  private async balance(tx: Tx, accountId: string, owed: boolean) {
    const lines = await tx.journalLine.findMany({ where: { accountId } });
    return lines.reduce((s, l) => s.plus((l.side === 'DEBIT') !== owed ? l.amount : l.amount.negated()), zero());
  }

  private async state(tx: Tx, id: string) {
    const committee = await tx.committee.findUnique({ where: { id }, include: { payments: true } });
    if (!committee) throw new NotFoundException('Committee not found');
    const entries = await tx.journalEntry.findMany({
      where: { id: { in: committee.payments.map((p) => p.entryId) }, reversedBy: { is: null } },
      include: { lines: { include: { account: { select: { type: true } } } } },
    });
    const byId = new Map(entries.map((e) => [e.id, e]));
    const standing = committee.payments.filter((p) => byId.has(p.entryId));
    const paid = new Set<number>([
      ...Array.from({ length: committee.paidBefore }, (_, i) => i + 1),
      ...standing.filter((p) => p.number > 0).map((p) => p.number),
    ]);
    const payout = standing.find((p) => p.number === 0);
    return { committee, paid, standing, byId, payout: payout ? byId.get(payout.entryId)! : null };
  }

  async view(id: string, tx: Tx = this.db) {
    const { committee: c, paid, standing, byId, payout } = await this.state(tx, id);
    const start = toDay(c.startOn);
    const schedule = Array.from({ length: c.totalInstallments }, (_, i) => {
      const number = i + 1;
      const link = standing.find((p) => p.number === number);
      return { number, dueOn: dueDate(start, c.frequency, i), paid: paid.has(number), paidOn: link ? toDay(byId.get(link.entryId)!.occurredOn) : null };
    });
    const next = schedule.find((s) => !s.paid) ?? null;
    // The only asset debited by a payout entry is the account that received the money.
    const received = payout?.lines.find((l) => l.side === 'DEBIT' && l.account.type === 'ASSET')?.amount ?? null;
    return {
      id: c.id,
      name: c.name,
      installmentAmount: c.installmentAmount.toFixed(2),
      totalInstallments: c.totalInstallments,
      paidInstallments: paid.size,
      remainingInstallments: c.totalInstallments - paid.size,
      frequency: c.frequency,
      startOn: start,
      expectedPayoutOn: c.expectedPayoutOn ? toDay(c.expectedPayoutOn) : null,
      expectedPayout: c.expectedPayout.toFixed(2),
      actualPayoutOn: payout ? toDay(payout.occurredOn) : null,
      actualPayout: received ? received.toFixed(2) : null,
      payoutReceived: Boolean(payout) || c.payoutBefore,
      contributed: c.installmentAmount.times(paid.size).toFixed(2),
      owedToYou: (await this.balance(tx, c.receivableAccountId, false)).toFixed(2),
      youOwe: (await this.balance(tx, c.payableAccountId, true)).toFixed(2),
      next,
      schedule,
    };
  }

  async list() {
    const rows = await this.db.committee.findMany({ orderBy: { name: 'asc' }, select: { id: true } });
    return Promise.all(rows.map((r) => this.view(r.id)));
  }

  /** `paidBefore` and `payoutBefore` describe a committee already running when tracking starts. */
  async create(input: CommitteeInput) {
    if (input.paidBefore > input.totalInstallments) throw new BadRequestException('More installments paid than the committee has');
    const id = randomUUID();
    const installment = new Prisma.Decimal(input.installmentAmount);
    await this.db.$transaction(async (tx) => {
      const make = (name: string, type: 'ASSET' | 'LIABILITY') =>
        tx.ledgerAccount.create({ data: { name, type, kind: 'COMMITTEE' } });
      const receivable = await make(`${input.name} committee (paid in)`, 'ASSET');
      const payable = await make(`${input.name} committee (to pay)`, 'LIABILITY');
      await tx.committee.create({
        data: {
          id, ...input,
          startOn: toDate(input.startOn),
          expectedPayoutOn: input.expectedPayoutOn ? toDate(input.expectedPayoutOn) : null,
          receivableAccountId: receivable.id,
          payableAccountId: payable.id,
        },
      });
      // What already happened before tracking is entered as an opening position, atomically.
      const opening = input.payoutBefore
        ? { accountId: payable.id, amount: installment.times(input.totalInstallments - input.paidBefore) }
        : { accountId: receivable.id, amount: installment.times(input.paidBefore) };
      if (opening.amount.greaterThan(0)) {
        await this.ledger.openWithin(tx, opening.accountId, opening.amount.toFixed(2), `committee-open-${id}`);
      }
      await this.audit.record(tx, 'committee.create', 'Committee', id);
    });
    return this.view(id);
  }

  payInstallment(id: string, input: Installment, key: string) {
    return this.ledger.post(key, { committee: id, ...input }, async (tx) => {
      await this.ledger.lock(tx, id);
      const { committee: c, paid } = await this.state(tx, id);
      if (input.number > c.totalInstallments) throw new BadRequestException('No such installment');
      if (paid.has(input.number)) throw new ConflictException(`Installment ${input.number} is already paid`);
      const source = await this.ledger.account(tx, input.accountId);
      if (source.type !== 'ASSET') throw new BadRequestException('Pay from a bank, wallet or cash account');

      // After the payout this repays what you owe; anything beyond that is paid in.
      const owed = await this.balance(tx, c.payableAccountId, true);
      const repay = Prisma.Decimal.min(owed.greaterThan(0) ? owed : zero(), c.installmentAmount);
      const save = c.installmentAmount.minus(repay);
      const lines: rules.Line[] = [{ accountId: source.id, side: 'CREDIT', amount: c.installmentAmount.toFixed(2) }];
      if (repay.greaterThan(0)) lines.push({ accountId: c.payableAccountId, side: 'DEBIT', amount: repay.toFixed(2) });
      if (save.greaterThan(0)) lines.push({ accountId: c.receivableAccountId, side: 'DEBIT', amount: save.toFixed(2) });
      return {
        type: 'TRANSFER',
        occurredOn: input.occurredOn,
        description: `${c.name} committee installment ${input.number} of ${c.totalInstallments}`,
        lines,
        after: (entryId) => tx.committeePayment.create({ data: { committeeId: id, number: input.number, entryId } }),
      };
    });
  }

  payout(id: string, input: Payout, key: string) {
    return this.ledger.post(key, { payout: id, ...input }, async (tx) => {
      await this.ledger.lock(tx, id);
      const { committee: c, paid, payout } = await this.state(tx, id);
      if (payout || c.payoutBefore) throw new ConflictException('The payout was already received');
      const bank = await this.ledger.account(tx, input.accountId);
      if (bank.type !== 'ASSET') throw new BadRequestException('Choose the account that received the money');

      const amount = new Prisma.Decimal(input.amount);
      const contributed = await this.balance(tx, c.receivableAccountId, false);
      const stillToPay = c.installmentAmount.times(c.totalInstallments - paid.size);
      // Anything above or below what you put in and still owe is a committee gain or fee.
      const difference = amount.minus(contributed).minus(stillToPay);
      const lines: rules.Line[] = [{ accountId: bank.id, side: 'DEBIT', amount: amount.toFixed(2) }];
      if (contributed.greaterThan(0)) lines.push({ accountId: c.receivableAccountId, side: 'CREDIT', amount: contributed.toFixed(2) });
      if (stillToPay.greaterThan(0)) lines.push({ accountId: c.payableAccountId, side: 'CREDIT', amount: stillToPay.toFixed(2) });
      if (difference.greaterThan(0)) {
        const gain = await this.ledger.category(tx, 'INCOME', 'Committee gain');
        lines.push({ accountId: gain.id, side: 'CREDIT', amount: difference.toFixed(2) });
      } else if (difference.lessThan(0)) {
        const fee = await this.ledger.category(tx, 'EXPENSE', 'Committee fees');
        lines.push({ accountId: fee.id, side: 'DEBIT', amount: difference.negated().toFixed(2) });
      }
      return {
        type: 'TRANSFER',
        occurredOn: input.occurredOn,
        description: `${c.name} committee payout`,
        lines,
        after: (entryId) => tx.committeePayment.create({ data: { committeeId: id, number: 0, entryId } }),
      };
    });
  }
}

@Controller('committees')
export class CommitteesController {
  constructor(private readonly committees: CommitteesService) {}

  @Get()
  list() {
    return this.committees.list();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.committees.view(id);
  }

  @Post()
  create(@Body(new ZodPipe(committeeSchema)) body: CommitteeInput) {
    return this.committees.create(body);
  }

  @Post(':id/installments')
  installment(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(installmentSchema)) body: Installment, @Headers('idempotency-key') key?: string) {
    return this.committees.payInstallment(id, body, requireKey(key));
  }

  @Post(':id/payout')
  payout(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(payoutSchema)) body: Payout, @Headers('idempotency-key') key?: string) {
    return this.committees.payout(id, body, requireKey(key));
  }
}
