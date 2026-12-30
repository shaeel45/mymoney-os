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
