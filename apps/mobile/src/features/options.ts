import type { AccountRef } from '../lib/types';

const choice = (list: AccountRef[]) => list.map((a) => ({ value: a.id, label: a.name }));
const open = (refs: AccountRef[]) => refs.filter((r) => !r.archived);

/** Bank, wallet, cash and other accounts that money can be paid from or into. */
export const moneyAccounts = (refs: AccountRef[]) =>
  choice(open(refs).filter((r) => ['BANK', 'WALLET', 'CASH', 'CUSTOM'].includes(r.kind)));
export const categories = (refs: AccountRef[], type: 'INCOME' | 'EXPENSE') => choice(open(refs).filter((r) => r.type === type));
