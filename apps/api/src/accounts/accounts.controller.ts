import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  createAccountSchema, createCategorySchema, openingBalanceSchema, updateAccountSchema,
  type CreateAccount, type CreateCategory, type OpeningBalance, type UpdateAccount,
} from '@mymoney/contracts';
import { ZodPipe } from '../common/zod.pipe';
import { LedgerService } from '../ledger/ledger.service';
import { requireKey } from '../ledger/transactions.controller';
import { AccountsService } from './accounts.service';

@Controller()
export class AccountsController {
  constructor(private readonly accounts: AccountsService, private readonly ledger: LedgerService) {}

  @Get('accounts')
  list() {
    return this.accounts.accounts();
  }

  @Get('accounts/summary')
  summary() {
    return this.accounts.summary();
  }

  @Post('accounts')
  create(@Body(new ZodPipe(createAccountSchema)) body: CreateAccount) {
    return this.accounts.createAccount(body);
  }

  @Patch('accounts/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateAccountSchema)) body: UpdateAccount) {
    return this.accounts.update(id, body);
  }

  @Post('accounts/:id/opening-balance')
  opening(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(openingBalanceSchema)) body: OpeningBalance,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.ledger.openingBalance(id, body, requireKey(key));
  }

  @Get('categories')
  categories() {
    return this.accounts.categories();
  }

  @Post('categories')
  createCategory(@Body(new ZodPipe(createCategorySchema)) body: CreateCategory) {
    return this.accounts.createCategory(body);
  }
}
