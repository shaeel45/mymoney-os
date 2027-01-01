/** Pure double-entry rules: intent in, balanced lines out. No database access. */

export type Side = 'DEBIT' | 'CREDIT';
export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';

export interface AccountRef { id: string; type: AccountType }
export interface Line { accountId: string; side: Side; amount: string }

export class PostingError extends Error {}

const debit = (a: AccountRef, amount: string): Line => ({ accountId: a.id, side: 'DEBIT', amount });
const credit = (a: AccountRef, amount: string): Line => ({ accountId: a.id, side: 'CREDIT', amount });

function need(account: AccountRef, allowed: AccountType[], label: string) {
  if (!allowed.includes(account.type)) {
    throw new PostingError(`${label} must be of type ${allowed.join(' or ')}`);
  }
}
const BALANCE_SHEET: AccountType[] = ['ASSET', 'LIABILITY'];

export function incomeLines(account: AccountRef, category: AccountRef, amount: string): Line[] {
  need(account, ['ASSET'], 'Account');
  need(category, ['INCOME'], 'Category');
  return [debit(account, amount), credit(category, amount)];
}

export function expenseLines(account: AccountRef, category: AccountRef, amount: string): Line[] {
  // A liability source means the expense was paid on credit.
  need(account, BALANCE_SHEET, 'Account');
  need(category, ['EXPENSE'], 'Category');
  return [debit(category, amount), credit(account, amount)];
}

export function refundLines(account: AccountRef, category: AccountRef, amount: string): Line[] {
  need(account, BALANCE_SHEET, 'Account');
  need(category, ['EXPENSE'], 'Category');
  return [debit(account, amount), credit(category, amount)];
}

/** Covers bank transfers, lending, borrowing, repayments and investment purchases. */
export function transferLines(
  from: AccountRef,
  to: AccountRef,
  amount: string,
  fee?: { amount: string; category: AccountRef },
): Line[] {
  need(from, BALANCE_SHEET, 'Source account');
  need(to, BALANCE_SHEET, 'Destination account');
  if (from.id === to.id) throw new PostingError('Source and destination must differ');
  const lines = [debit(to, amount), credit(from, amount)];
  if (fee) {
    need(fee.category, ['EXPENSE'], 'Fee category');
    lines.push(debit(fee.category, fee.amount), credit(from, fee.amount));
  }
  return lines;
}

/** INCREASE means the account's balance goes up, whether it is an asset or a liability. */
export function adjustmentLines(
  account: AccountRef,
  equity: AccountRef,
  direction: 'INCREASE' | 'DECREASE',
  amount: string,
): Line[] {
  need(account, BALANCE_SHEET, 'Account');
  const debitAccount = (account.type === 'ASSET') === (direction === 'INCREASE');
  return debitAccount ? [debit(account, amount), credit(equity, amount)] : [debit(equity, amount), credit(account, amount)];
}

/** One movement on your account against a category or another of your accounts. */
export function signedEntry(account: AccountRef, other: AccountRef, moneyIn: boolean, amount: string) {
  if (other.type === 'INCOME') {
    if (!moneyIn) throw new PostingError('Money going out needs an expense category');
    return { type: 'INCOME' as const, lines: incomeLines(account, other, amount) };
  }
  if (other.type === 'EXPENSE') {
    return moneyIn
      ? { type: 'REFUND' as const, lines: refundLines(account, other, amount) }
      : { type: 'EXPENSE' as const, lines: expenseLines(account, other, amount) };
  }
  return { type: 'TRANSFER' as const, lines: moneyIn ? transferLines(other, account, amount) : transferLines(account, other, amount) };
}

export const reverseLines = (lines: Line[]): Line[] =>
  lines.map((l) => ({ ...l, side: l.side === 'DEBIT' ? 'CREDIT' : 'DEBIT' }));
