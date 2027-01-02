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

const nonNegative = z.string().regex(/^(0|[1-9]\d{0,14})(\.\d{1,2})?$/, 'Use a plain decimal string with up to 2 places');
const day = z.iso.date();
const monthText = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');
const shortName = z.string().trim().min(1).max(60);
const frequency = z.enum(['MONTHLY', 'WEEKLY']);

export const budgetSchema = z.strictObject({ categoryId: id, month: monthText, limit: money });
export const budgetMonthSchema = z.strictObject({ month: monthText });
export const reserveSchema = z.strictObject({ amount: nonNegative });

export const recurringSchema = z.strictObject({
  name: shortName,
  type: z.enum(['EXPENSE', 'INCOME', 'TRANSFER']),
  amount: money,
  accountId: id,
  toAccountId: id.optional(),
  categoryId: id.optional(),
  isSalary: z.boolean().default(false),
  frequency,
  startOn: day,
});
export const updateRecurringSchema = z.strictObject({ name: shortName.optional(), amount: money.optional(), active: z.boolean().optional() });
export const recordOccurrenceSchema = z.strictObject({ dueOn: day, amount: money.optional(), occurredOn: day.optional() });
export const skipOccurrenceSchema = z.strictObject({ dueOn: day });

export const compliance = z.enum(['SHARIAH', 'CONVENTIONAL', 'UNSPECIFIED']);
export const investmentSchema = z.strictObject({
  name: shortName,
  category: shortName.default('Other'),
  compliance: compliance.default('UNSPECIFIED'),
  maturityOn: day.optional(),
});
export const updateInvestmentSchema = z.strictObject({
  category: shortName.optional(),
  compliance: compliance.optional(),
  maturityOn: day.nullable().optional(),
});
export const valuationSchema = z.strictObject({ asOf: day, value: nonNegative });
export const contributeSchema = z.strictObject({ accountId: id, amount: money, occurredOn: day });
export const redeemSchema = z.strictObject({ accountId: id, proceeds: money, cost: money, occurredOn: day });
export const investmentIncomeSchema = z.strictObject({ accountId: id, amount: money, kind: z.enum(['PROFIT', 'INTEREST']), occurredOn: day });

export const committeeSchema = z.strictObject({
  name: shortName,
  installmentAmount: money,
  totalInstallments: z.coerce.number().int().min(1).max(600),
  frequency,
  startOn: day,
  expectedPayoutOn: day.optional(),
  expectedPayout: money,
  paidBefore: z.coerce.number().int().min(0).max(600).default(0),
  payoutBefore: z.boolean().default(false),
});
export const installmentSchema = z.strictObject({ number: z.coerce.number().int().min(1), accountId: id, occurredOn: day });
export const payoutSchema = z.strictObject({ accountId: id, amount: money, occurredOn: day });

export const personSchema = z.strictObject({ name: shortName });
export const updatePersonSchema = z.strictObject({ lentDueOn: day.nullable().optional(), borrowedDueOn: day.nullable().optional() });
export const personActionSchema = z.strictObject({
  action: z.enum(['LEND', 'RECEIVE_REPAYMENT', 'BORROW', 'REPAY']),
  accountId: id,
  amount: money,
  occurredOn: day,
});

export type BudgetInput = z.infer<typeof budgetSchema>;
export type RecurringInput = z.infer<typeof recurringSchema>;
export type UpdateRecurring = z.infer<typeof updateRecurringSchema>;
export type RecordOccurrence = z.infer<typeof recordOccurrenceSchema>;
export type InvestmentInput = z.infer<typeof investmentSchema>;
export type UpdateInvestment = z.infer<typeof updateInvestmentSchema>;
export type Valuation = z.infer<typeof valuationSchema>;
export type Contribute = z.infer<typeof contributeSchema>;
export type Redeem = z.infer<typeof redeemSchema>;
export type InvestmentIncome = z.infer<typeof investmentIncomeSchema>;
export type CommitteeInput = z.infer<typeof committeeSchema>;
export type Installment = z.infer<typeof installmentSchema>;
export type Payout = z.infer<typeof payoutSchema>;
export type UpdatePerson = z.infer<typeof updatePersonSchema>;
export type PersonAction = z.infer<typeof personActionSchema>;

const column = z.number().int().min(0).max(100);
export const importUploadSchema = z.strictObject({
  accountId: id,
  fileName: z.string().trim().min(1).max(200),
  contentBase64: z.string().min(1).max(8_000_000, 'The file is too large (about 5 MB at most)'),
  password: z.string().max(100).optional(),
});
export const mappingSchema = z.strictObject({
  headerRow: z.number().int().min(0).max(3000),
  date: column,
  description: z.array(column).min(1).max(5),
  reference: column.optional(),
  amount: column.optional(),
  debit: column.optional(),
  credit: column.optional(),
  balance: column.optional(),
  dateOrder: z.enum(['DMY', 'MDY']),
  invertSign: z.boolean(),
}).refine((m) => (m.amount !== undefined) !== (m.debit !== undefined && m.credit !== undefined), {
  message: 'Choose either one amount column, or both money-out and money-in columns',
});
export const assignSchema = z.strictObject({
  /** ONE row, every row with the same description, or all rows still without a category. */
  scope: z.enum(['ONE', 'SAME_DESCRIPTION', 'ALL_UNASSIGNED_IN', 'ALL_UNASSIGNED_OUT']),
  rowId: id.optional(),
  decision: z.enum(['IMPORT', 'LINK', 'SKIP']).optional(),
  categoryId: id.optional(),
  otherAccountId: id.optional(),
});

export type ImportUpload = z.infer<typeof importUploadSchema>;
export type MappingInput = z.infer<typeof mappingSchema>;
export type AssignInput = z.infer<typeof assignSchema>;

export const notificationsSchema = z.strictObject({
  items: z.array(z.strictObject({
    app: z.string().min(1).max(200),
    title: z.string().max(200),
    text: z.string().max(1000),
    postedAt: z.iso.datetime(),
    accountId: id.optional(),
  })).min(1).max(50),
});
export const receiptSchema = z.strictObject({ lines: z.array(z.string().max(200)).min(1).max(300) });
export const confirmSuggestionSchema = z.strictObject({
  accountId: id,
  amount: money,
  occurredOn: day,
  description: z.string().trim().min(1).max(200),
  moneyIn: z.boolean(),
  categoryId: id.optional(),
  otherAccountId: id.optional(),
});
export const mergeTransferSchema = z.strictObject({ expenseId: id, incomeId: id });
export const assistantSchema = z.strictObject({
  messages: z.array(z.strictObject({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(8000) })).min(1).max(20),
}).refine((v) => v.messages[v.messages.length - 1].role === 'user', { message: 'The last message must be yours' });

export type DeviceTokenInput = z.infer<typeof deviceTokenSchema>;
export type NotificationsInput = z.infer<typeof notificationsSchema>;
export type ReceiptInput = z.infer<typeof receiptSchema>;
export type ConfirmSuggestion = z.infer<typeof confirmSuggestionSchema>;
export type MergeTransfer = z.infer<typeof mergeTransferSchema>;
export type AssistantInput = z.infer<typeof assistantSchema>;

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
export const deviceTokenSchema = z.strictObject({
  name: z.string().trim().min(1).max(80).optional(),
});

export type CreateTransaction = z.infer<typeof createTransactionSchema>;
export type ReverseTransaction = z.infer<typeof reverseTransactionSchema>;
export type ListTransactions = z.infer<typeof listTransactionsSchema>;
export type CreateAccount = z.infer<typeof createAccountSchema>;
export type UpdateAccount = z.infer<typeof updateAccountSchema>;
export type OpeningBalance = z.infer<typeof openingBalanceSchema>;
export type CreateCategory = z.infer<typeof createCategorySchema>;
