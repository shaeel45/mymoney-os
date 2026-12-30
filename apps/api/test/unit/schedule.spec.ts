import { dueDate, nextUnsettled, unsettled } from '../../src/common/schedule';

it('keeps month-end dates on the last day of shorter months', () => {
  expect([0, 1, 2, 12].map((i) => dueDate('2027-01-31', 'MONTHLY', i))).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2028-01-31']);
  expect(dueDate('2028-01-30', 'MONTHLY', 1)).toBe('2028-02-29');
  expect(dueDate('2026-12-28', 'WEEKLY', 1)).toBe('2027-01-04');
});

it('lists what is not yet settled', () => {
  const settled = new Set(['2027-01-05']);
  expect(unsettled('2027-01-05', 'WEEKLY', settled, '2027-01-19')).toEqual(['2027-01-12', '2027-01-19']);
  expect(nextUnsettled('2027-01-05', 'WEEKLY', settled)).toBe('2027-01-12');
});
