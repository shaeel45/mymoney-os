/** Sentences and hints computed from the ledger. No AI is involved, so every figure is exact. */
import { Injectable } from '@nestjs/common';
import { todayInKarachi, toDate, toDay } from '../common/dates';
import { addDays, dueDate } from '../common/schedule';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { normalize } from '../imports/statement';
import { ReportsService } from '../reports/reports.service';

const d = (v: string | Prisma.Decimal = '0') => new Prisma.Decimal(v);
export const rupees = (v: Prisma.Decimal) => {
  const [whole, paisa] = v.abs().toFixed(2).split('.');
  return `${v.isNegative() && !v.isZero() ? '-' : ''}Rs ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${paisa === '00' ? '' : `.${paisa}`}`;
};
const shift = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

export interface Insight { kind: 'summary' | 'change' | 'unusual' | 'budget'; text: string }

@Injectable()
export class InsightsService {
  constructor(private readonly db: PrismaService, private readonly reports: ReportsService) {}

  async month(month: string, today = todayInKarachi()) {
    const [current, ...past] = await Promise.all([month, shift(month, -1), shift(month, -2), shift(month, -3)].map((m) => this.reports.monthly(m)));
    const budgets = await this.db.budget.findMany({ where: { month: toDate(`${month}-01`) } });
    const out: Insight[] = [];
    const income = d(current.income);
    const expenses = d(current.expenses);
    const savings = d(current.savings);
    const share = income.greaterThan(0) ? ` (${savings.dividedBy(income).times(100).toDecimalPlaces(0).toString()}% of income)` : '';
    out.push({ kind: 'summary', text: `Income ${rupees(income)}, spending ${rupees(expenses)}, saved ${rupees(savings)}${share}.` });

    // Comparing a part month with a whole one would mislead.
    const finished = month < today.slice(0, 7);
    const previous = d(past[0].expenses);
    if (finished && previous.greaterThan(0)) {
      const change = expenses.minus(previous);
      out.push({ kind: 'change', text: `Spending was ${rupees(change.abs())} ${change.isNegative() ? 'lower' : 'higher'} than the month before.` });
    }

    const spent = current.categories.filter((c) => c.type === 'EXPENSE');
    if (spent.length) out.push({ kind: 'summary', text: `Largest category: ${spent[0].name}, ${rupees(d(spent[0].amount))}.` });

    const active = past.filter((p) => d(p.expenses).greaterThan(0));
    if (active.length >= 2) {
      for (const c of spent) {
        const average = active.reduce((s, p) => s.plus(p.categories.find((x) => x.id === c.id)?.amount ?? 0), d()).dividedBy(active.length).toDecimalPlaces(2);
        const amount = d(c.amount);
        if (average.greaterThan(0) && amount.greaterThan(average.times(1.5)) && amount.minus(average).greaterThanOrEqualTo(1000)) {
          out.push({ kind: 'unusual', text: `${c.name} is ${rupees(amount)}, above your recent average of ${rupees(average)}.` });
        }
      }
    }

    const day = Number(today.slice(8, 10));
    const length = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
    const names = new Map((await this.db.ledgerAccount.findMany({ where: { type: 'EXPENSE' } })).map((a) => [a.id, a.name]));
    for (const b of budgets) {
      const used = d(spent.find((c) => c.id === b.categoryId)?.amount ?? '0');
      const name = names.get(b.categoryId);
      if (used.greaterThan(b.limit)) {
        out.push({ kind: 'budget', text: `${name} is over budget by ${rupees(used.minus(b.limit))}.` });
      } else if (month === today.slice(0, 7) && day >= 7) {
        const pace = used.dividedBy(day).times(length).toDecimalPlaces(0);
        if (pace.greaterThan(b.limit)) {
          out.push({ kind: 'budget', text: `At this pace ${name} would reach about ${rupees(pace)} against a budget of ${rupees(b.limit)}.` });
        }
      }
    }
    return { month, items: out };
  }

  /** Patterns worth a look. Nothing changes unless the owner acts. */
  async hints(today = todayInKarachi()) {
    const entries = await this.db.journalEntry.findMany({
      where: { reversedBy: { is: null }, type: { in: ['EXPENSE', 'INCOME'] }, occurredOn: { gte: toDate(addDays(today, -180)) } },
      include: { lines: { include: { account: { select: { id: true, name: true, type: true } } } } },
      orderBy: { occurredOn: 'asc' },
      take: 3000,
    });
    const flat = entries.map((e) => {
      const own = e.lines.find((l) => l.account.type === 'ASSET' || l.account.type === 'LIABILITY')!;
      const other = e.lines.find((l) => l !== own)!;
      return { id: e.id, type: e.type, date: toDay(e.occurredOn), description: e.description, amount: own.amount, account: own.account, category: other.account };
    });

    const rules = new Set((await this.db.recurringRule.findMany()).map((r) => normalize(r.name)));
    const groups = new Map<string, typeof flat>();
    for (const e of flat.filter((x) => x.type === 'EXPENSE' && normalize(x.description))) {
      const key = `${e.account.id}|${e.category.id}|${normalize(e.description)}`;
      groups.set(key, [...(groups.get(key) ?? []), e]);
    }
    const recurring = [...groups.values()].flatMap((list) => {
      const months = new Set(list.map((e) => e.date.slice(0, 7)));
      const sorted = list.map((e) => e.amount).sort((a, b) => a.comparedTo(b));
      const middle = sorted[Math.floor(sorted.length / 2)];
      const last = list[list.length - 1];
      const steady = list.every((e) => e.amount.minus(middle).abs().lessThanOrEqualTo(middle.times(0.1)));
      // About once a month, not every few days.
      if (months.size < 3 || list.length > months.size + 1 || !steady || rules.has(normalize(last.description))) return [];
      return [{
        name: last.description, amount: last.amount.toFixed(2), accountId: last.account.id,
        categoryId: last.category.id, startOn: dueDate(last.date, 'MONTHLY', 1),
      }];
    });

    const used = new Set<string>();
    const transfers = flat.filter((e) => e.type === 'EXPENSE').flatMap((out) => {
      const into = flat.find((i) => i.type === 'INCOME' && !used.has(i.id) && i.account.id !== out.account.id
        && i.amount.equals(out.amount) && Math.abs(Date.parse(i.date) - Date.parse(out.date)) <= 2 * 86_400_000);
      if (!into) return [];
      used.add(into.id);
      return [{ expenseId: out.id, incomeId: into.id, amount: out.amount.toFixed(2), date: out.date, from: out.account.name, to: into.account.name }];
    });

    const same = new Map<string, typeof flat>();
    for (const e of flat) {
      const key = `${e.account.id}|${e.type}|${e.amount.toFixed(2)}|${e.date}|${normalize(e.description)}`;
      same.set(key, [...(same.get(key) ?? []), e]);
    }
    const duplicates = [...same.values()].filter((l) => l.length > 1).map((l) => ({
      entryId: l[1].id, description: l[0].description, amount: l[0].amount.toFixed(2), date: l[0].date, count: l.length,
    }));
    return { recurring: recurring.slice(0, 20), transfers: transfers.slice(0, 20), duplicates: duplicates.slice(0, 20) };
  }
}
