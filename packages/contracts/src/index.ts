import { z } from 'zod';

/** Money is always a decimal string. JavaScript numbers are never accepted. */
export const money = z
  .string()
  .regex(/^(0|[1-9]\d{0,14})(\.\d{1,2})?$/, 'Use a plain decimal string with up to 2 places')
  .refine((v) => /[1-9]/.test(v), 'Amount must be greater than zero');

/** A balance can be zero or negative (an overdraft, for example). */
export const signedMoney = z.string().regex(/^-?(0|[1-9]\d{0,14})(\.\d{1,2})?$/, 'Use a plain decimal string with up to 2 places');

const id = z.uuid();
const text = z.string().trim().min(1).max(200);

const common = {
  amount: money,
  occurredOn: z.iso.date().optional(),
  description: text,
  notes: z.string().max(2000).optional(),
  paymentMethod: z.string().max(50).optional(),
  counterparty: z.string().trim().min(1).max(100).optional(),
};

export const createTransactionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('INCOME'), accountId: id, categoryId: id, ...common }),
  z.strictObject({ type: z.literal('EXPENSE'), accountId: id, categoryId: id, ...common }),
  z.strictObject({ type: z.literal('REFUND'), accountId: id, categoryId: id, ...common }),
  z.strictObject({
    type: z.literal('TRANSFER'),
    fromAccountId: id,
    toAccountId: id,
    fee: money.optional(),
    feeCategoryId: id.optional(),
    ...common,
  }),
  z.strictObject({ type: z.literal('ADJUSTMENT'), accountId: id, direction: z.enum(['INCREASE', 'DECREASE']), ...common }),
]);

export const reverseTransactionSchema = z.strictObject({
  reason: text,
  occurredOn: z.iso.date().optional(),
});

export const updateNotesSchema = z.strictObject({ notes: z.string().max(2000).nullable() });

export const listTransactionsSchema = z.strictObject({
  accountId: id.optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  cursor: id.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const accountKinds = ['BANK', 'WALLET', 'CASH', 'CUSTOM', 'RECEIVABLE', 'PAYABLE', 'INVESTMENT'] as const;

export const monthlyReportSchema = z.strictObject({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM'),
});

export const netWorthSchema = z.strictObject({ months: z.coerce.number().int().min(1).max(36).default(12) });

export const reconcileSchema = z.strictObject({ accountId: id, asOf: z.iso.date(), statementBalance: signedMoney });

export const listReconciliationsSchema = z.strictObject({ accountId: id.optional() });

export type Reconcile = z.infer<typeof reconcileSchema>;

export const createAccountSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  kind: z.enum(accountKinds),
  isLiquid: z.boolean().optional(),
});

export const updateAccountSchema = z.strictObject({
  name: z.string().trim().min(1).max(100).optional(),
  isLiquid: z.boolean().optional(),
  archived: z.boolean().optional(),
});

export const openingBalanceSchema = z.strictObject({ amount: money, occurredOn: z.iso.date() });

export const createCategorySchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  type: z.enum(['INCOME', 'EXPENSE']),
});

export const loginSchema = z.strictObject({ email: z.email(), password: z.string().min(1).max(200) });
export const refreshSchema = z.strictObject({ refreshToken: z.string().min(20).max(200) });

export type CreateTransaction = z.infer<typeof createTransactionSchema>;
export type ReverseTransaction = z.infer<typeof reverseTransactionSchema>;
export type ListTransactions = z.infer<typeof listTransactionsSchema>;
export type CreateAccount = z.infer<typeof createAccountSchema>;
export type UpdateAccount = z.infer<typeof updateAccountSchema>;
export type OpeningBalance = z.infer<typeof openingBalanceSchema>;
export type CreateCategory = z.infer<typeof createCategorySchema>;
