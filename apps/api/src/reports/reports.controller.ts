import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  listReconciliationsSchema, monthlyReportSchema, netWorthSchema, reconcileSchema, type Reconcile,
} from '@mymoney/contracts';
import { ZodPipe } from '../common/zod.pipe';
import { ReportsService } from './reports.service';

@Controller()
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('reports/monthly')
  monthly(@Query(new ZodPipe(monthlyReportSchema)) query: { month: string }) {
    return this.reports.monthly(query.month);
  }

  @Get('reports/net-worth')
  netWorth(@Query(new ZodPipe(netWorthSchema)) query: { months: number }) {
    return this.reports.netWorth(query.months);
  }

  @Get('reports/validation')
  validation() {
    return this.reports.validate();
  }

  @Get('reconciliations')
  list(@Query(new ZodPipe(listReconciliationsSchema)) query: { accountId?: string }) {
    return this.reports.reconciliations(query.accountId ?? null);
  }

  @Post('reconciliations')
  reconcile(@Body(new ZodPipe(reconcileSchema)) body: Reconcile) {
    return this.reports.reconcile(body);
  }
}
