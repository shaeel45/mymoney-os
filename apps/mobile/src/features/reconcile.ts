import { signedMoney } from '@mymoney/contracts';
import { cleanAmount, formatMoney, toPaisa } from '../lib/money';
import type { AccountType, Reconciliation } from '../lib/types';

export function parseStatement(input: string): string | null {
  const value = cleanAmount(input);
  return signedMoney.safeParse(value).success ? value : null;
}

const size = (value: string) => (value.startsWith('-') ? value.slice(1) : value);

export function explain(result: Reconciliation, type: AccountType): string {
  if (result.status === 'MATCHED') return 'Your records agree with the statement.';
  const more = toPaisa(result.difference) > BigInt(0);
  const amount = formatMoney(size(result.difference));
  if (type === 'LIABILITY') {
    return more
      ? `You owe ${amount} more than recorded. Look for money borrowed or a purchase on credit that is missing.`
      : `You owe ${amount} less than recorded. Look for a missing repayment or an entry made twice.`;
  }
  return more
    ? `The statement has ${amount} more than your records. Look for missing income or an expense entered twice.`
    : `The statement has ${amount} less than your records. Look for a missing expense, fee or transfer.`;
}

/** Pre-fills the entry screen. Nothing is posted until the owner presses Save. */
export function adjustmentParams(result: Reconciliation) {
  return {
    type: 'ADJUSTMENT',
    accountId: result.accountId,
    amount: size(result.difference),
    direction: toPaisa(result.difference) > BigInt(0) ? 'INCREASE' : 'DECREASE',
    occurredOn: result.asOf,
    description: 'Reconciliation difference',
  };
}

export const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** The period to look through: after the last statement that matched, up to this one. */
export function searchFrom(history: Reconciliation[], current: Reconciliation): string | undefined {
  const matched = history.find((r) => r.status === 'MATCHED' && r.asOf < current.asOf);
  return matched && nextDay(matched.asOf);
}
