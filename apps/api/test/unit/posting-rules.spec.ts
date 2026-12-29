import fc from 'fast-check';
import * as rules from '../../src/ledger/posting-rules';

const account = (id: string, type: rules.AccountType) => ({ id, type });
const bank = account('bank', 'ASSET');
const wallet = account('wallet', 'ASSET');
const debt = account('debt', 'LIABILITY');
const salary = account('salary', 'INCOME');
const food = account('food', 'EXPENSE');
const equity = account('equity', 'EQUITY');

const paisa = (s: string) => BigInt(s.replace('.', ''));
const net = (lines: rules.Line[]) =>
  lines.reduce((sum, l) => sum + (l.side === 'DEBIT' ? paisa(l.amount) : -paisa(l.amount)), 0n);
const amount = fc.bigInt({ min: 1n, max: 10n ** 14n }).map((n) => `${n / 100n}.${String(n % 100n).padStart(2, '0')}`);

describe('posting rules', () => {
  it('every rule produces a balanced entry that its reversal cancels', () => {
    fc.assert(
      fc.property(amount, amount, fc.constantFrom('INCREASE' as const, 'DECREASE' as const), (a, fee, direction) => {
        for (const lines of [
          rules.incomeLines(bank, salary, a),
          rules.expenseLines(bank, food, a),
          rules.refundLines(bank, food, a),
          rules.transferLines(bank, wallet, a),
          rules.transferLines(bank, wallet, a, { amount: fee, category: food }),
          rules.adjustmentLines(debt, equity, direction, a),
        ]) {
          expect(net(lines)).toBe(0n);
          expect(net([...lines, ...rules.reverseLines(lines)])).toBe(0n);
        }
      }),
    );
  });

  it('increases a liability with a credit and an asset with a debit', () => {
    expect(rules.adjustmentLines(debt, equity, 'INCREASE', '5')[1]).toMatchObject({ accountId: 'debt', side: 'CREDIT' });
    expect(rules.adjustmentLines(bank, equity, 'INCREASE', '5')[0]).toMatchObject({ accountId: 'bank', side: 'DEBIT' });
  });

  it('rejects the wrong account types', () => {
    expect(() => rules.incomeLines(bank, food, '1')).toThrow(rules.PostingError);
    expect(() => rules.expenseLines(bank, salary, '1')).toThrow(rules.PostingError);
    expect(() => rules.transferLines(bank, food, '1')).toThrow(rules.PostingError);
    expect(() => rules.transferLines(bank, bank, '1')).toThrow(rules.PostingError);
  });
});
