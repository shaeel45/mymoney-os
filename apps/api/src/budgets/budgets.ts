import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { budgetMonthSchema, budgetSchema, type BudgetInput } from '@mymoney/contracts';
import { AuditService } from '../audit/audit.service';
import { toDate } from '../common/dates';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { ReportsService } from '../reports/reports.service';

const first = (month: string) => toDate(`${month}-01`);

@Injectable()
export class BudgetsService {
  constructor(
    private readonly db: PrismaService,
    private readonly reports: ReportsService,
    private readonly audit: AuditService,
  ) {}

  /** Spending comes from the ledger, so refunds and reversals are already taken off. */
  async month(month: string) {
    const [budgets, report, categories] = await Promise.all([
      this.db.budget.findMany({ where: { month: first(month) } }),
      this.reports.monthly(month),
      this.db.ledgerAccount.findMany({ where: { type: 'EXPENSE' }, orderBy: { name: 'asc' } }),
    ]);
    const spentOn = new Map(report.categories.filter((c) => c.type === 'EXPENSE').map((c) => [c.id, c.amount]));
    const limitOf = new Map(budgets.map((b) => [b.categoryId, b.limit]));
    let limit = new Prisma.Decimal(0);
    let spent = new Prisma.Decimal(0);
    const items = categories
      .filter((c) => limitOf.has(c.id))
      .map((c) => {
        const cap = limitOf.get(c.id)!;
        const used = new Prisma.Decimal(spentOn.get(c.id) ?? 0);
        limit = limit.plus(cap);
        spent = spent.plus(used);
        return {
          categoryId: c.id, name: c.name, limit: cap.toFixed(2), spent: used.toFixed(2),
          remaining: cap.minus(used).toFixed(2), over: used.greaterThan(cap),
        };
      });
    return { month, limit: limit.toFixed(2), spent: spent.toFixed(2), remaining: limit.minus(spent).toFixed(2), items };
  }

  async set(input: BudgetInput) {
    const category = await this.db.ledgerAccount.findUnique({ where: { id: input.categoryId } });
    if (category?.type !== 'EXPENSE') throw new BadRequestException('Budgets are for expense categories');
    const key = { categoryId: input.categoryId, month: first(input.month) };
    await this.db.$transaction(async (tx) => {
      const saved = await tx.budget.upsert({ where: { categoryId_month: key }, create: { ...key, limit: input.limit }, update: { limit: input.limit } });
      await this.audit.record(tx, 'budget.set', 'Budget', saved.id);
    });
    return this.month(input.month);
  }

  async remove(categoryId: string, month: string) {
    await this.db.$transaction(async (tx) => {
      await tx.budget.deleteMany({ where: { categoryId, month: first(month) } });
      await this.audit.record(tx, 'budget.remove', 'Budget', categoryId);
    });
  }

  /** Copies last month's limits for categories that have none yet. */
  async copyPrevious(month: string) {
    const [y, m] = month.split('-').map(Number);
    const previous = new Date(Date.UTC(y, m - 2, 1));
    const rows = await this.db.budget.findMany({ where: { month: previous } });
    await this.db.budget.createMany({
      data: rows.map((r) => ({ categoryId: r.categoryId, month: first(month), limit: r.limit })),
      skipDuplicates: true,
    });
    return this.month(month);
  }
}

@Controller('budgets')
export class BudgetsController {
  constructor(private readonly budgets: BudgetsService) {}

  @Get()
  month(@Query(new ZodPipe(budgetMonthSchema)) query: { month: string }) {
    return this.budgets.month(query.month);
  }

  @Put()
  set(@Body(new ZodPipe(budgetSchema)) body: BudgetInput) {
    return this.budgets.set(body);
  }

  @Post('copy')
  copy(@Body(new ZodPipe(budgetMonthSchema)) body: { month: string }) {
    return this.budgets.copyPrevious(body.month);
  }

  @Delete(':categoryId/:month')
  @HttpCode(204)
  remove(@Param('categoryId', ParseUUIDPipe) categoryId: string, @Param(new ZodPipe(budgetMonthSchema.loose())) p: { month: string }) {
    return this.budgets.remove(categoryId, p.month);
  }
}
