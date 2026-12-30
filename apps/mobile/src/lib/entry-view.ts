import { sum } from './money';
import type { Entry } from './types';

/** How one entry reads in a list: the headline amount, its direction and the accounts involved. */
export function describeEntry(entry: Entry) {
  const amount = sum(entry.lines.filter((l) => l.side === 'DEBIT').map((l) => l.amount));
  const own = entry.lines.filter((l) => l.accountType === 'ASSET' || l.accountType === 'LIABILITY');
  const gain = own.some((l) => l.side === 'DEBIT');
  const loss = own.some((l) => l.side === 'CREDIT');
  // Both sides on own accounts means money only moved.
  const direction: 'in' | 'out' | 'move' = gain && loss ? 'move' : gain ? 'in' : 'out';
  const names = [...new Set(entry.lines.map((l) => l.accountName))];
  const route =
    direction === 'move'
      ? `${own.find((l) => l.side === 'CREDIT')!.accountName} → ${own.find((l) => l.side === 'DEBIT')!.accountName}`
      : names.join(' · ');
  // For a transfer with a fee, show what moved, not the fee on top.
  const headline = direction === 'move' ? own.find((l) => l.side === 'DEBIT')!.amount : amount;
  return { amount: headline, direction, route };
}
