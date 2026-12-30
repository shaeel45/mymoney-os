import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { CreateAccount, CreateCategory, UpdateAccount } from '@mymoney/contracts';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';

export interface AccountBalance {
  id: string; name: string; type: string; kind: string; isLiquid: boolean; archived: boolean; balance: string;
}

@Injectable()
export class AccountsService {
  constructor(private readonly db: PrismaService, private readonly audit: AuditService) {}

  /** Balances are always summed from journal lines; nothing is cached. `asOf` includes that whole day. */
  balances(asOf = '9999-12-31'): Promise<AccountBalance[]> {
    return this.db.$queryRaw<AccountBalance[]>`
      SELECT a."id", a."name", a."type"::text AS "type", a."kind"::text AS "kind", a."isLiquid",
             a."archivedAt" IS NOT NULL AS "archived",
             (COALESCE(SUM(CASE
                WHEN l."side" IS NULL THEN 0
                WHEN (l."side" = 'DEBIT') = (a."type" IN ('ASSET', 'EXPENSE')) THEN l."amount"
                ELSE -l."amount" END), 0))::numeric(18,2)::text AS "balance"
      FROM "app"."LedgerAccount" a
      LEFT JOIN ("app"."JournalLine" l
                 JOIN "app"."JournalEntry" e ON e."id" = l."entryId" AND e."occurredOn" <= ${asOf}::date)
             ON l."accountId" = a."id"
      GROUP BY a."id"
      ORDER BY a."type", a."name"`;
  }

  async accounts() {
    return (await this.balances()).filter((a) => a.type === 'ASSET' || a.type === 'LIABILITY');
  }

  async categories() {
    return (await this.balances()).filter((a) => a.type === 'INCOME' || a.type === 'EXPENSE');
  }

  async summary() {
    const zero = new Prisma.Decimal(0);
    let assets = zero, liabilities = zero, liquid = zero;
    for (const a of await this.accounts()) {
      if (a.type === 'ASSET') assets = assets.plus(a.balance);
      else liabilities = liabilities.plus(a.balance);
      if (a.isLiquid) liquid = liquid.plus(a.balance);
    }
    return {
      totalAssets: assets.toFixed(2),
      totalLiabilities: liabilities.toFixed(2),
      netWorth: assets.minus(liabilities).toFixed(2),
      liquidAssets: liquid.toFixed(2),
    };
  }

  createAccount(input: CreateAccount) {
    const type = input.kind === 'PAYABLE' ? 'LIABILITY' : 'ASSET';
    const liquidByDefault = ['BANK', 'WALLET', 'CASH'].includes(input.kind);
    if (type === 'LIABILITY' && input.isLiquid) throw new BadRequestException('A liability cannot be a liquid asset');
    return this.db.$transaction(async (tx) => {
      const account = await tx.ledgerAccount.create({
        data: { name: input.name, kind: input.kind, type, isLiquid: input.isLiquid ?? liquidByDefault },
      });
      // Accounts of these kinds also appear in the investment list or the people ledger.
      if (input.kind === 'INVESTMENT') await tx.investment.create({ data: { accountId: account.id } });
      if (input.kind === 'RECEIVABLE' || input.kind === 'PAYABLE') {
        const field = input.kind === 'RECEIVABLE' ? 'receivableAccountId' : 'payableAccountId';
        const person = await tx.person.findUnique({ where: { name: input.name } });
        if (!person) await tx.person.create({ data: { name: input.name, [field]: account.id } });
        else if (!person[field]) await tx.person.update({ where: { id: person.id }, data: { [field]: account.id } });
      }
      await this.audit.record(tx, 'account.create', 'LedgerAccount', account.id);
      return account;
    });
  }

  createCategory(input: CreateCategory) {
    return this.db.$transaction(async (tx) => {
      const category = await tx.ledgerAccount.create({ data: { ...input, kind: 'CATEGORY' } });
      await this.audit.record(tx, 'category.create', 'LedgerAccount', category.id);
      return category;
    });
  }

  async update(id: string, input: UpdateAccount) {
    const account = (await this.balances()).find((a) => a.id === id && a.kind !== 'SYSTEM');
    if (!account) throw new NotFoundException('Account not found');
    if (input.isLiquid && account.type !== 'ASSET') throw new BadRequestException('Only an asset can be liquid');
    const isBalanceSheet = account.type === 'ASSET' || account.type === 'LIABILITY';
    if (input.archived && isBalanceSheet && !new Prisma.Decimal(account.balance).isZero()) {
      throw new ConflictException('Only an account with a zero balance can be archived');
    }
    const { archived, ...data } = input;
    return this.db.$transaction(async (tx) => {
      const updated = await tx.ledgerAccount.update({
        where: { id },
        data: { ...data, archivedAt: archived === undefined ? undefined : archived ? new Date() : null },
      });
      await this.audit.record(tx, 'account.update', 'LedgerAccount', id, { fields: Object.keys(input) });
      return updated;
    });
  }
}
