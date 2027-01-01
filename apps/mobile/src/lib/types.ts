export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';

export interface Account {
  id: string; name: string; type: AccountType; kind: string; isLiquid: boolean; archived: boolean; balance: string;
}
export type AccountRef = Omit<Account, 'balance'>;

export interface Entry {
  id: string;
  type: 'OPENING' | 'INCOME' | 'EXPENSE' | 'TRANSFER' | 'REFUND' | 'ADJUSTMENT' | 'REVERSAL';
  occurredOn: string;
  description: string;
  notes: string | null;
  counterparty: string | null;
  reversalOfId: string | null;
  reversedById: string | null;
  lines: { accountId: string; accountName: string; accountType: AccountType; side: 'DEBIT' | 'CREDIT'; amount: string }[];
}

export interface Summary { totalAssets: string; totalLiabilities: string; netWorth: string; liquidAssets: string }
export interface MonthReport {
  month: string; income: string; expenses: string; savings: string;
  openingNetWorth: string; closingNetWorth: string; openingBalances: string; adjustments: string;
  categories: { id: string; name: string; type: 'INCOME' | 'EXPENSE'; amount: string }[];
  accounts: { id: string; name: string; type: AccountType; opening: string; moneyIn: string; moneyOut: string; closing: string }[];
}

export interface NetWorthHistory { points: { month: string; assets: string; liabilities: string; netWorth: string }[] }

export interface Reconciliation {
  id: string; accountId: string; accountName: string; asOf: string;
  statementBalance: string; ledgerBalance: string; difference: string;
  status: 'MATCHED' | 'MISMATCHED'; changedSince: boolean;
}

export interface Validation { ok: boolean; checks: { id: string; label: string; ok: boolean; detail: string }[]; warnings: string[] }

export interface Overview {
  until: string; untilSalary: boolean; liquid: string; reserve: string; obligationsTotal: string; availableToSpend: string;
  netWorth: string; netWorthAtCost: string; unrealized: string;
  obligations: { kind: string; label: string; dueOn: string; amount: string }[];
}
export interface BudgetMonth {
  limit: string; spent: string; remaining: string;
  items: { categoryId: string; name: string; limit: string; spent: string; remaining: string; over: boolean }[];
}
export interface Recurring {
  id: string; name: string; type: string; amount: string; isSalary: boolean; frequency: string;
  active: boolean; nextDueOn: string; overdue: boolean; history: { dueOn: string; entryId: string | null }[];
}
export interface Investment {
  id: string; name: string; category: string; compliance: 'SHARIAH' | 'CONVENTIONAL' | 'UNSPECIFIED'; maturityOn: string | null;
  invested: string; withdrawn: string; bookValue: string; value: string; unrealized: string; realized: string;
  profitReceived: string; interestReceived: string; valuedOn: string | null; valuationStale: boolean;
}
export interface Committee {
  id: string; name: string; installmentAmount: string; totalInstallments: number; paidInstallments: number;
  remainingInstallments: number; expectedPayoutOn: string | null; expectedPayout: string;
  actualPayoutOn: string | null; actualPayout: string | null; payoutReceived: boolean;
  contributed: string; owedToYou: string; youOwe: string;
  next: { number: number; dueOn: string } | null;
  schedule: { number: number; dueOn: string; paid: boolean; paidOn: string | null }[];
}
export interface Person {
  id: string; name: string; owesYou: string; youOwe: string; lentDueOn: string | null; borrowedDueOn: string | null;
}

export interface Suggestion {
  id: string; source: 'NOTIFICATION' | 'RECEIPT' | 'ASSISTANT'; moneyIn: boolean; amount: string | null; occurredOn: string;
  description: string; detail: string | null; accountId: string | null; categoryId: string | null; toAccountId: string | null;
  possibleDuplicate: string | null;
}
export interface Hints {
  recurring: { name: string; amount: string; accountId: string; categoryId: string; startOn: string }[];
  transfers: { expenseId: string; incomeId: string; amount: string; date: string; from: string; to: string }[];
  duplicates: { entryId: string; description: string; amount: string; date: string; count: number }[];
}
export interface Insights { month: string; items: { kind: string; text: string }[] }
