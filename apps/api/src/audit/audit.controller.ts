import { Controller, Get, Query } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';

@Controller('audit')
export class AuditController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  list(@Query('limit') limit?: string) {
    const take = Math.min(Math.max(Number(limit) || 50, 1), 200);
    return this.db.auditLog.findMany({ orderBy: [{ at: 'desc' }, { id: 'desc' }], take });
  }
}
