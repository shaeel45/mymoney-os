import { money } from '@mymoney/contracts';
import { databaseConfig } from '../../src/database/connection';
import { todayInKarachi } from '../../src/common/dates';

it('accepts only positive decimal strings as money', () => {
  for (const ok of ['1', '0.01', '10000.50']) expect(money.safeParse(ok).success).toBe(true);
  for (const bad of [10, '0', '0.00', '-1', '1.005', '1e3', '01', ' 1']) expect(money.safeParse(bad).success).toBe(false);
});

it('refuses a remote database without a CA certificate', () => {
  expect(() => databaseConfig({ DATABASE_URL: 'postgresql://u:p@db.example.com:5432/postgres' })).toThrow('CA_CERT');
  expect(databaseConfig({ DATABASE_URL: 'postgresql://u:p@localhost:5432/x?schema=app' }).connectionString).not.toContain('schema');
});

it('uses the Pakistan calendar date', () => {
  expect(todayInKarachi(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01');
});
