import { Body, Controller, Get, Injectable, Put } from '@nestjs/common';
import { reserveSchema } from '@mymoney/contracts';
import { AccountsService } from '../accounts/accounts.service';
import { AuditService } from '../audit/audit.service';
import { CommitteesService } from '../committees/committees';
import { todayInKarachi, toDay } from '../common/dates';
import { addDays, unsettled } from '../common/schedule';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { InvestmentsService } from '../investments/investments';
import { PeopleService } from '../people/people';
import { RecurringService } from '../recurring/recurring';

export interface Obligation { kind: 'BILL' | 'COMMITTEE' | 'DEBT'; label: string; dueOn: string; amount: string }

const zero = () => new Prisma.Decimal(0);

@Injectable()
export class OverviewService {
  constructor(
    private readonly db: PrismaService,
    private readonly accounts: AccountsService,
    private readonly recurring: RecurringService,
    private readonly committees: CommitteesService,
    private readonly people: PeopleService,
    private readonly investments: InvestmentsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Available to spend = liquid money - everything due before the next salary - your reserve.
   * Without a salary item, the period is the next 30 days.
   */
  async overview(today = todayInKarachi()) {
    const [balances, salary, reserve, rules, committees, people, investments] = await Promise.all([
      this.accounts.balances(today),
      this.recurring.nextSalaryAfter(today),
      this.db.setting.findUnique({ where: { key: 'reserve' } }),
      this.db.recurringRule.findMany({ where: { active: true, type: { in: ['EXPENSE', 'TRANSFER'] } } }),
      this.committees.list(),
      this.people.list(),
      this.investments.list(),
    ]);
    const before = salary ?? addDays(today, 30);
    const lastDay = addDays(before, -1);
    const liquidIds = new Set(balances.filter((a) => a.isLiquid).map((a) => a.id));
    const obligations: Obligation[] = [];

    for (const r of rules) {
      // Moving money between liquid accounts does not reduce what can be spent.
      if (!liquidIds.has(r.accountId) || (r.type === 'TRANSFER' && liquidIds.has(r.toAccountId!))) continue;
      const settled = new Set((await this.recurring.settledDates(r.id)).keys());
      for (const dueOn of unsettled(toDay(r.startOn), r.frequency, settled, lastDay)) {
        obligations.push({ kind: 'BILL', label: r.name, dueOn, amount: r.amount.toFixed(2) });
      }
    }
    for (const c of committees) {
      for (const s of c.schedule.filter((x) => !x.paid && x.dueOn <= lastDay)) {
        obligations.push({ kind: 'COMMITTEE', label: `${c.name} installment ${s.number}`, dueOn: s.dueOn, amount: c.installmentAmount });
      }
    }
    for (const p of people) {
      if (p.borrowedDueOn && p.borrowedDueOn <= lastDay && new Prisma.Decimal(p.youOwe).greaterThan(0)) {
        obligations.push({ kind: 'DEBT', label: `Repay ${p.name}`, dueOn: p.borrowedDueOn, amount: p.youOwe });
      }
    }
    obligations.sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.label.localeCompare(b.label));

    const sum = (values: string[]) => values.reduce((s, v) => s.plus(v), zero());
    const liquid = sum(balances.filter((a) => a.isLiquid).map((a) => a.balance));
    const assets = sum(balances.filter((a) => a.type === 'ASSET').map((a) => a.balance));
    const liabilities = sum(balances.filter((a) => a.type === 'LIABILITY').map((a) => a.balance));
    const unrealized = sum(investments.map((i) => i.unrealized));
    const due = sum(obligations.map((o) => o.amount));
    const keep = new Prisma.Decimal(reserve?.value ?? 0);
    return {
      asOf: today,
      until: before,
      untilSalary: Boolean(salary),
      liquid: liquid.toFixed(2),
      obligations,
      obligationsTotal: due.toFixed(2),
      reserve: keep.toFixed(2),
      availableToSpend: liquid.minus(due).minus(keep).toFixed(2),
      netWorthAtCost: assets.minus(liabilities).toFixed(2),
      unrealized: unrealized.toFixed(2),
      netWorth: assets.minus(liabilities).plus(unrealized).toFixed(2),
    };
  }

  async setReserve(amount: string) {
    await this.db.$transaction(async (tx) => {
      await tx.setting.upsert({ where: { key: 'reserve' }, create: { key: 'reserve', value: amount }, update: { value: amount } });
      await this.audit.record(tx, 'settings.reserve', 'Setting', 'reserve');
    });
    return this.overview();
  }
}

@Controller()
export class OverviewController {
  constructor(private readonly overviews: OverviewService) {}

  @Get('reports/overview')
  overview() {
    return this.overviews.overview();
  }

  @Put('settings/reserve')
  reserve(@Body(new ZodPipe(reserveSchema)) body: { amount: string }) {
    return this.overviews.setReserve(body.amount);
  }
}
