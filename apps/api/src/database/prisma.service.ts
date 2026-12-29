import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { databaseConfig } from './connection';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({
      adapter: new PrismaPg(databaseConfig(process.env)),
      // Remote databases add latency; keep a sensible ceiling on posting transactions.
      transactionOptions: { maxWait: 5000, timeout: 15000 },
    });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
