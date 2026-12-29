/** Accounts and categories from the specification. No balances are created. */
export const DEFAULT_ACCOUNTS = [
  { name: 'UBL', kind: 'BANK', isLiquid: true },
  { name: 'Habib Metro', kind: 'BANK', isLiquid: true },
  { name: 'EasyPaisa', kind: 'WALLET', isLiquid: true },
  { name: 'Cash in Hand', kind: 'CASH', isLiquid: true },
  { name: 'Other', kind: 'CUSTOM', isLiquid: false },
] as const;

export const DEFAULT_CATEGORIES = {
  INCOME: ['Salary', 'Other income'],
  EXPENSE: ['Food', 'Transport', 'Bills', 'Bank charges', 'Other expense'],
} as const;
