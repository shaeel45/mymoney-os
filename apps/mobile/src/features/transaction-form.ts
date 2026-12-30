import { createTransactionSchema, money, type CreateTransaction } from '@mymoney/contracts';
import { z } from 'zod';
import { cleanAmount } from '../lib/money';

export const FORM_TYPES = ['EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'ADJUSTMENT'] as const;

export const formSchema = z
  .object({
    type: z.enum(FORM_TYPES),
    amount: z.string(),
    accountId: z.string(),
    toAccountId: z.string(),
    categoryId: z.string(),
    fee: z.string(),
    direction: z.enum(['INCREASE', 'DECREASE']),
    description: z.string().max(200),
    counterparty: z.string().max(100),
    occurredOn: z.string(),
  })
  .superRefine((v, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (!money.safeParse(cleanAmount(v.amount)).success) fail('amount', 'Enter an amount above zero');
    if (!v.accountId) fail('accountId', 'Choose an account');
    if (!z.iso.date().safeParse(v.occurredOn).success) fail('occurredOn', 'Use YYYY-MM-DD');
    if (['EXPENSE', 'INCOME', 'REFUND'].includes(v.type) && !v.categoryId) fail('categoryId', 'Choose a category');
    if (v.type === 'TRANSFER') {
      if (!v.toAccountId) fail('toAccountId', 'Choose where the money goes');
      else if (v.toAccountId === v.accountId) fail('toAccountId', 'Choose a different account');
      if (v.fee && !money.safeParse(cleanAmount(v.fee)).success) fail('fee', 'Enter a fee above zero, or leave it empty');
    }
  });

export type FormValues = z.infer<typeof formSchema>;

export function emptyForm(occurredOn: string, preset: Partial<FormValues> = {}): FormValues {
  return {
    type: 'EXPENSE', amount: '', accountId: '', toAccountId: '', categoryId: '', fee: '',
    direction: 'INCREASE', description: '', counterparty: '', occurredOn, ...preset,
  };
}

/** Turns what was typed into the exact request the API accepts. */
export function buildPayload(v: FormValues, fallbackDescription: string, feeCategoryId?: string): CreateTransaction {
  const common = {
    amount: cleanAmount(v.amount),
    occurredOn: v.occurredOn, // Always sent, so an entry synced later keeps its real date.
    description: v.description.trim() || fallbackDescription,
    ...(v.counterparty.trim() && { counterparty: v.counterparty.trim() }),
  };
  let body: unknown;
  if (v.type === 'TRANSFER') {
    const fee = cleanAmount(v.fee);
    if (fee && !feeCategoryId) throw new Error('Add an expense category for fees first');
    body = { type: v.type, fromAccountId: v.accountId, toAccountId: v.toAccountId, ...(fee && { fee, feeCategoryId }), ...common };
  } else if (v.type === 'ADJUSTMENT') {
    body = { type: v.type, accountId: v.accountId, direction: v.direction, ...common };
  } else {
    body = { type: v.type, accountId: v.accountId, categoryId: v.categoryId, ...common };
  }
  return createTransactionSchema.parse(body);
}
