import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/auth.guard';
import { PrismaService } from './database/prisma.service';

@Controller()
export class HealthController {
  constructor(private readonly db: PrismaService) {}

  @Public()
  @Get('health')
  async health() {
    await this.db.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  }

  /** When the last backup succeeded, so the app can warn if it is old. */
  @Get('backups/latest')
  async latestBackup() {
    const run = await this.db.backupRun.findFirst({ where: { succeeded: true }, orderBy: { startedAt: 'desc' } });
    return { lastSucceededAt: run?.finishedAt ?? null, restoreTestedAt: run?.restoreTestedAt ?? null };
  }
}
