import { BadRequestException, Body, Controller, Get, Headers, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  createTransactionSchema, listTransactionsSchema, reverseTransactionSchema, updateNotesSchema,
  type CreateTransaction, type ListTransactions, type ReverseTransaction,
} from '@mymoney/contracts';
import { ZodPipe } from '../common/zod.pipe';
import { LedgerService } from './ledger.service';

export function requireKey(key: string | undefined): string {
  if (!key || !/^[A-Za-z0-9_-]{8,100}$/.test(key)) {
    throw new BadRequestException('Send an Idempotency-Key header (8 to 100 letters, digits, - or _)');
  }
  return key;
}

@Controller('transactions')
export class TransactionsController {
  constructor(private readonly ledger: LedgerService) {}

  @Get()
  list(@Query(new ZodPipe(listTransactionsSchema)) query: ListTransactions) {
    return this.ledger.list(query);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.ledger.get(id);
  }

  @Post()
  create(
    @Body(new ZodPipe(createTransactionSchema)) body: CreateTransaction,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.ledger.create(body, requireKey(key));
  }

  @Post(':id/reverse')
  reverse(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(reverseTransactionSchema)) body: ReverseTransaction,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.ledger.reverse(id, body, requireKey(key));
  }

  @Patch(':id')
  notes(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateNotesSchema)) body: { notes: string | null }) {
    return this.ledger.updateNotes(id, body.notes);
  }
}
