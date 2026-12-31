import { BadRequestException, Injectable } from '@nestjs/common';
import type { Reconcile } from '@mymoney/contracts';
import { AccountsService, type AccountBalance } from '../accounts/accounts.service';
import { AuditService } from '../audit/audit.service';
import { todayInKarachi, toDate, toDay } from '../common/dates';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';

const money = (v: string | Prisma.Decimal = '0') => new Prisma.Decimal(v);
const total = (rows: AccountBalance[], type: string) =>
  rows.filter((r) => r.type === type).reduce((sum, r) => sum.plus(r.balance), money());

/** First and last day of a YYYY-MM month, and the day before it starts. */
export function monthBounds(month: string) {
  const [year, number] = month.split('-').map(Number);
  const at = (m: number, d: number) => toDay(new Date(Date.UTC(year, m, d)));
  return { from: at(number - 1, 1), to: at(number, 0), before: at(number - 1, 0) };
}

export interface Check { id: string; label: string; ok: boolean; detail: string }

@Injectable()
export class ReportsService {
  constructor(
    private readonly db: PrismaService,
    private readonly accounts: AccountsService,
    private readonly audit: AuditService,
  ) {}

  private netWorthOf(rows: AccountBalance[]) {
    return total(rows, 'ASSET').minus(total(rows, 'LIABILITY'));
  }

  /**
   * One month. The books guarantee:
   * closing net worth - opening net worth = savings + opening balances + adjustments.
   */
  async monthly(month: string) {
    const { from, to, before } = monthBounds(month);
    const [start, end, flows] = await Promise.all([
      this.accounts.balances(before),
      this.accounts.balances(to),
      // Money in and out per account. An entry and its reversal inside the same month cancel out.
      this.db.$queryRaw<{ id: string; moneyIn: string; moneyOut: string }[]>`
        SELECT a."id",
          COALESCE(SUM(l."amount") FILTER (WHERE (l."side" = 'DEBIT') = (a."type" = 'ASSET')), 0)::numeric(18,2)::text AS "moneyIn",
          COALESCE(SUM(l."amount") FILTER (WHERE (l."side" = 'DEBIT') <> (a."type" = 'ASSET')), 0)::numeric(18,2)::text AS "moneyOut"
        FROM "app"."JournalLine" l
        JOIN "app"."JournalEntry" e ON e."id" = l."entryId"
        JOIN "app"."LedgerAccount" a ON a."id" = l."accountId" AND a."type" IN ('ASSET', 'LIABILITY')
        WHERE e."occurredOn" BETWEEN ${from}::date AND ${to}::date
          AND NOT EXISTS (
            SELECT 1 FROM "app"."JournalEntry" other
            WHERE (other."id" = e."reversalOfId" OR other."reversalOfId" = e."id")
              AND other."occurredOn" BETWEEN ${from}::date AND ${to}::date)
        GROUP BY a."id"`,
    ]);

    const startOf = new Map(start.map((r) => [r.id, r.balance]));
    const change = (r: AccountBalance) => money(r.balance).minus(startOf.get(r.id) ?? '0');
    const flowOf = new Map(flows.map((f) => [f.id, f]));

    const categories = end
      .filter((r) => r.type === 'INCOME' || r.type === 'EXPENSE')
      .map((r) => ({ id: r.id, name: r.name, type: r.type, value: change(r) }))
      .filter((r) => !r.value.isZero())
      .sort((a, b) => b.value.comparedTo(a.value) || a.name.localeCompare(b.name));
    const sumType = (type: string) => categories.filter((c) => c.type === type).reduce((s, c) => s.plus(c.value), money());
    const equityChange = (name: string) =>
      end.filter((r) => r.type === 'EQUITY' && r.name === name).reduce((s, r) => s.plus(change(r)), money());

    const income = sumType('INCOME');
    const expenses = sumType('EXPENSE');
    return {
      month,
      income: income.toFixed(2),
      expenses: expenses.toFixed(2),
      savings: income.minus(expenses).toFixed(2),
      openingNetWorth: this.netWorthOf(start).toFixed(2),
      closingNetWorth: this.netWorthOf(end).toFixed(2),
      openingBalances: equityChange('Opening balance equity').toFixed(2),
      adjustments: equityChange('Balance adjustments').toFixed(2),
      categories: categories.map(({ value, ...c }) => ({ ...c, amount: value.toFixed(2) })),
      accounts: end
        .filter((r) => r.type === 'ASSET' || r.type === 'LIABILITY')
        .map((r) => ({
          id: r.id,
          name: r.name,
          type: r.type,
          opening: startOf.get(r.id) ?? '0.00',
          moneyIn: flowOf.get(r.id)?.moneyIn ?? '0.00',
          moneyOut: flowOf.get(r.id)?.moneyOut ?? '0.00',
          closing: r.balance,
        }))
        .filter((r) => [r.opening, r.moneyIn, r.moneyOut, r.closing].some((v) => !money(v).isZero())),
    };
  }

  /** Net worth at the end of each of the last `months` months. Investments count at the amount put in. */
  async netWorth(months: number, today = todayInKarachi()) {
    const [year, number] = today.split('-').map(Number);
    const wanted = Array.from({ length: months }, (_, i) =>
      toDay(new Date(Date.UTC(year, number - months + i, 1))).slice(0, 7),
    );
    // One query for all history: the change per month, then a running total.
    const changes = await this.db.$queryRaw<{ month: string; type: 'ASSET' | 'LIABILITY'; change: string }[]>`
      SELECT to_char(e."occurredOn", 'YYYY-MM') AS "month", a."type"::text AS "type",
             SUM(CASE WHEN (l."side" = 'DEBIT') = (a."type" = 'ASSET') THEN l."amount" ELSE -l."amount" END)::numeric(18,2)::text AS "change"
      FROM "app"."JournalLine" l
      JOIN "app"."JournalEntry" e ON e."id" = l."entryId"
      JOIN "app"."LedgerAccount" a ON a."id" = l."accountId" AND a."type" IN ('ASSET', 'LIABILITY')
      GROUP BY 1, 2`;
    const upTo = (month: string, type: string) =>
      changes.filter((c) => c.type === type && c.month <= month).reduce((sum, c) => sum.plus(c.change), money());
    return {
      points: wanted.map((month) => {
        const assets = upTo(month, 'ASSET');
        const liabilities = upTo(month, 'LIABILITY');
        return {
          month,
          assets: assets.toFixed(2),
          liabilities: liabilities.toFixed(2),
          netWorth: assets.minus(liabilities).toFixed(2),
        };
      }),
    };
  }

  async reconcile(input: Reconcile) {
    if (input.asOf > todayInKarachi()) throw new BadRequestException('A statement cannot be dated in the future');
    const account = (await this.accounts.balances(input.asOf)).find((a) => a.id === input.accountId);
    if (!account || (account.type !== 'ASSET' && account.type !== 'LIABILITY')) {
      throw new BadRequestException('Only asset and liability accounts can be reconciled');
    }
    const id = await this.db.$transaction(async (tx) => {
      const created = await tx.reconciliation.create({
        data: {
          accountId: account.id,
          asOf: toDate(input.asOf),
          statementBalance: input.statementBalance,
          ledgerBalance: account.balance,
        },
      });
      await this.audit.record(tx, 'reconciliation.create', 'Reconciliation', created.id);
      return created.id;
    });
    return (await this.reconciliations(account.id)).find((r) => r.id === id)!;
  }

  /**
   * Newest first. The status always reflects the ledger as it is now, so a later back-dated
   * entry that breaks an earlier match is shown. `latestOnly` gives one row per account.
   */
  async reconciliations(accountId: string | null = null, latestOnly = false) {
    const rows = await this.db.$queryRaw<{
      id: string; accountId: string; accountName: string; asOf: string; createdAt: Date;
      statement: string; recorded: string; current: string;
    }[]>`
      WITH picked AS (
        SELECT r.*, row_number() OVER (PARTITION BY r."accountId" ORDER BY r."asOf" DESC, r."createdAt" DESC) AS "rank"
        FROM "app"."Reconciliation" r
        WHERE ${accountId}::text IS NULL OR r."accountId" = ${accountId}::text
      )
      SELECT p."id", p."accountId", a."name" AS "accountName", to_char(p."asOf", 'YYYY-MM-DD') AS "asOf", p."createdAt",
             p."statementBalance"::text AS "statement", p."ledgerBalance"::text AS "recorded",
             COALESCE((
               SELECT SUM(CASE WHEN (l."side" = 'DEBIT') = (a."type" = 'ASSET') THEN l."amount" ELSE -l."amount" END)
               FROM "app"."JournalLine" l JOIN "app"."JournalEntry" e ON e."id" = l."entryId"
               WHERE l."accountId" = p."accountId" AND e."occurredOn" <= p."asOf"
             ), 0)::numeric(18,2)::text AS "current"
      FROM picked p JOIN "app"."LedgerAccount" a ON a."id" = p."accountId"
      WHERE NOT ${latestOnly}::boolean OR p."rank" = 1
      ORDER BY p."asOf" DESC, p."createdAt" DESC
      LIMIT 200`;
    return rows.map((r) => {
      const difference = money(r.statement).minus(r.current);
      return {
        id: r.id,
        accountId: r.accountId,
        accountName: r.accountName,
        asOf: r.asOf,
        createdAt: r.createdAt,
        statementBalance: money(r.statement).toFixed(2),
        ledgerBalance: money(r.current).toFixed(2),
        /** Statement minus ledger: positive means the books are missing money. */
        difference: difference.toFixed(2),
        status: difference.isZero() ? ('MATCHED' as const) : ('MISMATCHED' as const),
        changedSince: !money(r.current).equals(r.recorded),
      };
    });
  }

  /** Checks the books from the raw lines, independently of the rules that wrote them. */
  async validate() {
    const [[broken], [trial], [mirror], [future], balances] = await Promise.all([
      this.db.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS "count" FROM (
          SELECT e."id" FROM "app"."JournalEntry" e LEFT JOIN "app"."JournalLine" l ON l."entryId" = e."id"
          GROUP BY e."id"
          HAVING count(l."id") < 2 OR SUM(CASE WHEN l."side" = 'DEBIT' THEN l."amount" ELSE -l."amount" END) <> 0
        ) AS x`,
      this.db.$queryRaw<{ debit: string; credit: string }[]>`
        SELECT COALESCE(SUM("amount") FILTER (WHERE "side" = 'DEBIT'), 0)::text AS "debit",
               COALESCE(SUM("amount") FILTER (WHERE "side" = 'CREDIT'), 0)::text AS "credit"
        FROM "app"."JournalLine"`,
      // A reversal must cancel its original account by account.
      this.db.$queryRaw<{ count: number }[]>`
        SELECT count(DISTINCT x."reversal")::int AS "count" FROM (
          SELECT r."id" AS "reversal", l."accountId"
          FROM "app"."JournalEntry" r
          JOIN "app"."JournalLine" l ON l."entryId" IN (r."id", r."reversalOfId")
          WHERE r."reversalOfId" IS NOT NULL
          GROUP BY r."id", l."accountId"
          HAVING SUM(CASE WHEN l."side" = 'DEBIT' THEN l."amount" ELSE -l."amount" END) <> 0
        ) AS x`,
      this.db.journalEntry.count({ where: { occurredOn: { gt: toDate(todayInKarachi()) } } }).then((count) => [{ count }]),
      this.accounts.balances(),
    ]);

    const assets = total(balances, 'ASSET');
    const liabilities = total(balances, 'LIABILITY');
    const equation = total(balances, 'EQUITY').plus(total(balances, 'INCOME')).minus(total(balances, 'EXPENSE'));
    const debit = money(trial.debit);
    const checks: Check[] = [
      { id: 'entries', label: 'Every entry balances', ok: broken.count === 0, detail: `${broken.count} broken` },
      {
        id: 'trial',
        label: 'Total debits equal total credits',
        ok: debit.equals(trial.credit),
        detail: `${debit.toFixed(2)} and ${money(trial.credit).toFixed(2)}`,
      },
      {
        id: 'equation',
        label: 'Net worth agrees with income, spending and opening balances',
        ok: assets.minus(liabilities).equals(equation),
        detail: `${assets.minus(liabilities).toFixed(2)} and ${equation.toFixed(2)}`,
      },
      { id: 'reversals', label: 'Every reversal cancels its original', ok: mirror.count === 0, detail: `${mirror.count} wrong` },
    ];

    const warnings: string[] = [];
    for (const a of balances) {
      if (a.type === 'ASSET' && money(a.balance).isNegative() && !money(a.balance).isZero()) {
        warnings.push(`${a.name} is below zero (${a.balance}). An entry or opening balance may be missing.`);
      }
    }
    if (future.count) warnings.push(`${future.count} entries are dated in the future.`);
    const beforeOpening = await this.db.$queryRaw<{ name: string; count: number }[]>`
      SELECT a."name", count(DISTINCT e."id")::int AS "count"
      FROM "app"."JournalEntry" o
      JOIN "app"."JournalLine" ol ON ol."entryId" = o."id"
      JOIN "app"."LedgerAccount" a ON a."id" = ol."accountId" AND a."type" IN ('ASSET', 'LIABILITY')
      JOIN "app"."JournalLine" l ON l."accountId" = a."id"
      JOIN "app"."JournalEntry" e ON e."id" = l."entryId"
      WHERE o."type" = 'OPENING' AND e."type" NOT IN ('OPENING', 'REVERSAL') AND e."occurredOn" <= o."occurredOn"
        AND NOT EXISTS (SELECT 1 FROM "app"."JournalEntry" r WHERE r."reversalOfId" IN (o."id", e."id"))
      GROUP BY a."name"`;
    for (const b of beforeOpening) {
      warnings.push(`${b.name} has ${b.count} entries dated on or before its opening balance. They may be counted twice.`);
    }
    const latest = new Map((await this.reconciliations(null, true)).map((r) => [r.accountId, r]));
    for (const a of balances) {
      if (!a.isLiquid || a.archived) continue;
      const check = latest.get(a.id);
      if (!check) warnings.push(`${a.name} has never been reconciled.`);
      else if (check.status === 'MISMATCHED') warnings.push(`${a.name} does not match its statement of ${check.asOf}.`);
    }

    return { ok: checks.every((c) => c.ok), checks, warnings };
  }
}
