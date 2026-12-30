import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { DatabaseModule } from './database/database.module';
import { AuthController } from './auth/auth.controller';
import { AuthGuard } from './auth/auth.guard';
import { AuthService } from './auth/auth.service';
import { AccountsController } from './accounts/accounts.controller';
import { AccountsService } from './accounts/accounts.service';
import { LedgerService } from './ledger/ledger.service';
import { TransactionsController } from './ledger/transactions.controller';
import { AuditController } from './audit/audit.controller';
import { HealthController } from './health.controller';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';
import { planningControllers, planningProviders } from './planning.module';

function jwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  return secret;
}

@Module({
  imports: [
    DatabaseModule,
    JwtModule.registerAsync({
      useFactory: () => ({ secret: jwtSecret(), signOptions: { expiresIn: '15m', algorithm: 'HS256' } }),
    }),
    ThrottlerModule.forRoot([{ limit: 30, ttl: 60_000 }]),
  ],
  controllers: [AuthController, AccountsController, TransactionsController, AuditController, ReportsController, HealthController, ...planningControllers],
  providers: [AuthService, AccountsService, LedgerService, ReportsService, ...planningProviders, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}
