import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import request from 'supertest';

const email = 'owner@example.test';
const password = 'test-only-password-123';

let app: INestApplication;
let owner: Client;
let token = '';
const ids: Record<string, string> = {};

const http = () => request(app.getHttpServer());
const get = (path: string) => http().get(`/v1${path}`).auth(token, { type: 'bearer' });
const send = (path: string, body: object, key: string = randomUUID()) =>
  http().post(`/v1${path}`).auth(token, { type: 'bearer' }).set('Idempotency-Key', key).send(body);
const post = async (body: object) => (await send('/transactions', body).expect(201)).body;
const balance = async (name: string): Promise<string> => {
  const all = [...(await get('/accounts').expect(200)).body, ...(await get('/categories').expect(200)).body];
  return all.find((a: { name: string }) => a.name === name).balance;
};
const netWorth = async (): Promise<string> => (await get('/accounts/summary').expect(200)).body.netWorth;
const login = async () => (await http().post('/v1/auth/login').send({ email, password }).expect(200)).body;
const ignoredAlert = {
  app: 'com.nayapay.app',
  title: 'NayaPay',
  text: 'Your OTP for Rs 750 is 123456',
  postedAt: '2016-03-01T07:00:00.000Z',
};

beforeAll(async () => {
  process.env.DATABASE_URL = process.env.TEST_APP_URL;
  process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-123';
  owner = new Client({ connectionString: process.env.TEST_OWNER_URL });
  await owner.connect();

  const { AppModule } = await import('../../src/app.module');
  const { configureApp } = await import('../../src/app.setup');
  const { PrismaService } = await import('../../src/database/prisma.service');
  const { hashPassword } = await import('../../src/auth/password');
  const { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES } = await import('../../src/cli/defaults');
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = module.createNestApplication();
  configureApp(app);
  await app.init();

  const db = app.get(PrismaService);
  await db.user.create({ data: { email, passwordHash: await hashPassword(password) } });
  for (const a of DEFAULT_ACCOUNTS) ids[a.name] = (await db.ledgerAccount.create({ data: { ...a, type: 'ASSET' } })).id;
  for (const [type, names] of Object.entries(DEFAULT_CATEGORIES)) {
    for (const name of names) {
      ids[name] = (await db.ledgerAccount.create({ data: { name, type: type as 'INCOME', kind: 'CATEGORY' } })).id;
    }
  }
  token = (await login()).accessToken;
});

afterAll(async () => {
  await app?.close();
  await owner?.end();
});

describe('access control', () => {
  it.each(['/accounts', '/categories', '/transactions', '/audit', '/backups/latest'])('%s needs a session', async (path) => {
    await http().get(`/v1${path}`).expect(401);
    await http().get(`/v1${path}`).auth('not-a-token', { type: 'bearer' }).expect(401);
  });

  it('health is public', () => http().get('/v1/health').expect(200));

  it('issues device tokens for notifications only, and stores only their hash', async () => {
    await http().post('/v1/auth/device-token').send({ name: 'Test phone' }).expect(401);
    const made = (await http().post('/v1/auth/device-token').auth(token, { type: 'bearer' }).send({ name: 'Test phone' }).expect(200)).body;
    expect(made).toMatchObject({ name: 'Test phone' });
    expect(made.id).toBeTruthy();
    expect(made.createdAt).toBeTruthy();
    expect(made.token).toMatch(/^mmdt_[A-Za-z0-9_-]{40,}$/);

    const stored = await owner.query('SELECT "tokenHash" FROM app."DeviceToken" WHERE "id" = $1', [made.id]);
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.rows[0].tokenHash).not.toContain(made.token);

    const sent = await http().post('/v1/suggestions/notifications')
      .auth(made.token, { type: 'bearer' }).send({ items: [ignoredAlert] }).expect(201);
    expect(sent.body).toEqual({ posted: 0, review: 0, repeated: 0, ignored: 1 });

    await http().get('/v1/accounts').auth(made.token, { type: 'bearer' }).expect(401);
    await http().get('/v1/suggestions').auth(made.token, { type: 'bearer' }).expect(401);
    await http().post('/v1/transactions').auth(made.token, { type: 'bearer' }).send({}).expect(401);
    await http().post('/v1/auth/device-token').auth(made.token, { type: 'bearer' }).send({}).expect(401);
    await http().post('/v1/auth/logout').auth(made.token, { type: 'bearer' }).expect(401);
  });

  it('rotates refresh tokens and ends the session family on reuse', async () => {
    const first = await login();
    const device = (await http().post('/v1/auth/device-token')
      .auth(first.accessToken, { type: 'bearer' }).send({ name: 'Refresh phone' }).expect(200)).body;
    const second = (await http().post('/v1/auth/refresh').send({ refreshToken: first.refreshToken }).expect(200)).body;
    await http().post('/v1/suggestions/notifications')
      .auth(device.token, { type: 'bearer' }).send({ items: [ignoredAlert] }).expect(201);
    await http().post('/v1/auth/refresh').send({ refreshToken: first.refreshToken }).expect(401);
    await http().post('/v1/auth/refresh').send({ refreshToken: second.refreshToken }).expect(401);
    await http().get('/v1/accounts').auth(second.accessToken, { type: 'bearer' }).expect(401);
    await http().post('/v1/suggestions/notifications')
      .auth(device.token, { type: 'bearer' }).send({ items: [ignoredAlert] }).expect(401);
  });

  it('logout ends the session at once', async () => {
    const other = await login();
    const device = (await http().post('/v1/auth/device-token')
      .auth(other.accessToken, { type: 'bearer' }).send({ name: 'Logout phone' }).expect(200)).body;
    await http().post('/v1/suggestions/notifications')
      .auth(device.token, { type: 'bearer' }).send({ items: [ignoredAlert] }).expect(201);
    await http().post('/v1/auth/logout').auth(other.accessToken, { type: 'bearer' }).expect(204);
    await http().get('/v1/accounts').auth(other.accessToken, { type: 'bearer' }).expect(401);
    await http().post('/v1/suggestions/notifications')
      .auth(device.token, { type: 'bearer' }).send({ items: [ignoredAlert] }).expect(401);
    await get('/accounts').expect(200);
  });
});

describe('critical accounting cases', () => {
  let expenseId = '';

  it('1. salary of 10,000 increases assets by 10,000', async () => {
    await post({ type: 'INCOME', accountId: ids.UBL, categoryId: ids.Salary, amount: '10000', description: 'Salary' });
    expect(await balance('UBL')).toBe('10000.00');
    expect(await netWorth()).toBe('10000.00');
  });

  it('2. an expense of 2,000 decreases assets by 2,000', async () => {
    const entry = await post({ type: 'EXPENSE', accountId: ids.UBL, categoryId: ids.Food, amount: '2000', description: 'Groceries' });
    expenseId = entry.id;
    expect(await balance('UBL')).toBe('8000.00');
    expect(await netWorth()).toBe('8000.00');
  });

  it('3. a transfer does not change net worth, and its fee is an expense', async () => {
    await post({ type: 'TRANSFER', fromAccountId: ids.UBL, toAccountId: ids.EasyPaisa, amount: '5000', description: 'Move' });
    expect(await netWorth()).toBe('8000.00');
    expect(await balance('EasyPaisa')).toBe('5000.00');
    await post({
      type: 'TRANSFER', fromAccountId: ids.UBL, toAccountId: ids.EasyPaisa, amount: '1000',
      fee: '25', feeCategoryId: ids['Bank charges'], description: 'Move with fee',
    });
    expect(await netWorth()).toBe('7975.00');
    expect(await balance('Salary')).toBe('10000.00');
  });

  it('4. an investment purchase changes asset mix, not net worth', async () => {
    const fund = (await send('/accounts', { name: 'Test fund', kind: 'INVESTMENT' }).expect(201)).body;
    const before = await netWorth();
    await post({ type: 'TRANSFER', fromAccountId: ids.EasyPaisa, toAccountId: fund.id, amount: '2000', description: 'Invest' });
    expect(await balance('Test fund')).toBe('2000.00');
    expect(await netWorth()).toBe(before);
  });

  it('5. a repayment reduces the receivable and increases cash', async () => {
    const loan = (await send('/accounts', { name: 'Lent to Ali', kind: 'RECEIVABLE' }).expect(201)).body;
    await post({ type: 'TRANSFER', fromAccountId: ids.EasyPaisa, toAccountId: loan.id, amount: '1500', counterparty: 'Ali', description: 'Lent' });
    await post({ type: 'TRANSFER', fromAccountId: loan.id, toAccountId: ids['Cash in Hand'], amount: '500', counterparty: 'Ali', description: 'Repaid' });
    expect(await balance('Lent to Ali')).toBe('1000.00');
    expect(await balance('Cash in Hand')).toBe('500.00');
    expect(await netWorth()).toBe('7975.00');
  });

  it('7. a reversal restores balances and keeps the original', async () => {
    const before = await balance('UBL');
    const reversal = (await send(`/transactions/${expenseId}/reverse`, { reason: 'Entered twice' }).expect(201)).body;
    expect(Number(await balance('UBL'))).toBe(Number(before) + 2000);
    expect(await balance('Food')).toBe('0.00');
    const original = (await get(`/transactions/${expenseId}`).expect(200)).body;
    expect(original.reversedById).toBe(reversal.id);
    expect(original.lines).toHaveLength(2);
    await send(`/transactions/${expenseId}/reverse`, { reason: 'again' }).expect(409);
    await send(`/transactions/${reversal.id}/reverse`, { reason: 'undo' }).expect(409);
  });

  it('adds paisa exactly', async () => {
    for (const amount of ['0.10', '0.20']) {
      await post({ type: 'INCOME', accountId: ids.Other, categoryId: ids['Other income'], amount, description: 'Small' });
    }
    expect(await balance('Other')).toBe('0.30');
  });
});

describe('posting safety', () => {
  const expense = () => ({ type: 'EXPENSE', accountId: ids.UBL, categoryId: ids.Transport, amount: '100', description: 'Fare' });
  const count = async () => Number((await owner.query('SELECT count(*) FROM app."JournalEntry"')).rows[0].count);

  it('a repeated key posts once', async () => {
    const before = await count();
    const key = randomUUID();
    const a = await send('/transactions', expense(), key).expect(201);
    const b = await send('/transactions', expense(), key).expect(201);
    expect(b.body.id).toBe(a.body.id);
    expect(await count()).toBe(before + 1);
    await send('/transactions', { ...expense(), amount: '101' }, key).expect(409);
  });

  it('simultaneous identical requests post once', async () => {
    const before = await count();
    const key = randomUUID();
    const results = await Promise.all([1, 2, 3, 4].map(() => send('/transactions', expense(), key)));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(await count()).toBe(before + 1);
  });

  it('simultaneous reversals succeed only once', async () => {
    const entry = await post(expense());
    const results = await Promise.all([1, 2].map(() => send(`/transactions/${entry.id}/reverse`, { reason: 'x' })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('allows one active opening balance, even under concurrency', async () => {
    const path = `/accounts/${ids['Habib Metro']}/opening-balance`;
    const results = await Promise.all([1, 2].map(() => send(path, { amount: '300', occurredOn: '2026-12-01' })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await balance('Habib Metro')).toBe('300.00');
    const first = results.find((r) => r.status === 201)!.body;
    await send(`/transactions/${first.id}/reverse`, { reason: 'wrong figure' }).expect(201);
    await send(path, { amount: '350', occurredOn: '2026-12-01' }).expect(201);
    expect(await balance('Habib Metro')).toBe('350.00');
  });

  it('rejects bad input without writing anything', async () => {
    const before = await count();
    await send('/transactions', { ...expense(), amount: 100 }).expect(400);
    await send('/transactions', { ...expense(), occurredOn: '2026-02-30' }).expect(400);
    await send('/transactions', { ...expense(), categoryId: ids.Salary }).expect(400);
    await send('/transactions', { ...expense(), accountId: randomUUID() }).expect(400);
    await http().post('/v1/transactions').auth(token, { type: 'bearer' }).send(expense()).expect(400);
    expect(await count()).toBe(before);
  });

  it('rolls the whole posting back if any step fails', async () => {
    const before = await count();
    await owner.query('REVOKE INSERT ON app."AuditLog" FROM mymoney_app');
    try {
      await send('/transactions', expense()).expect(500);
    } finally {
      await owner.query('GRANT INSERT ON app."AuditLog" TO mymoney_app');
    }
    expect(await count()).toBe(before);
  });

  it('will not archive an account that still holds money', async () => {
    await http().patch(`/v1/accounts/${ids.UBL}`).auth(token, { type: 'bearer' }).send({ archived: true }).expect(409);
  });

  it('lists with pagination and allows editing notes only', async () => {
    const page = (await get('/transactions?limit=2').expect(200)).body;
    expect(page.items).toHaveLength(2);
    const next = (await get(`/transactions?limit=2&cursor=${page.nextCursor}`).expect(200)).body;
    expect(next.items[0].id).not.toBe(page.items[0].id);
    const res = await http().patch(`/v1/transactions/${page.items[0].id}`).auth(token, { type: 'bearer' })
      .send({ notes: 'checked' }).expect(200);
    expect(res.body.notes).toBe('checked');
  });

  it('keeps amounts and descriptions out of the audit log', async () => {
    const { rows } = await owner.query('SELECT meta::text AS meta FROM app."AuditLog" WHERE meta IS NOT NULL');
    expect(rows.map((r) => r.meta).join()).not.toMatch(/amount|description|Groceries/);
  });
});

describe('database rules hold even without the API', () => {
  const inTransaction = async (statements: string[], asApp = false) => {
    await owner.query('BEGIN');
    try {
      if (asApp) await owner.query('SET LOCAL ROLE mymoney_app');
      for (const sql of statements) await owner.query(sql);
      await owner.query('COMMIT');
    } catch (e) {
      await owner.query('ROLLBACK');
      throw e;
    }
  };
  const entry = (id: string) =>
    `INSERT INTO app."JournalEntry" ("id","type","occurredOn","description","idempotencyKey","requestHash")
     VALUES ('${id}','EXPENSE','2026-12-01','raw','${id}','x')`;
  const line = (entryId: string, side: string, amount: string) =>
    `INSERT INTO app."JournalLine" ("id","entryId","accountId","side","amount")
     VALUES ('${randomUUID()}','${entryId}','${ids.UBL}','${side}',${amount})`;

  it('rejects unbalanced, empty and non-positive entries', async () => {
    const id = randomUUID();
    await expect(inTransaction([entry(id), line(id, 'DEBIT', '10'), line(id, 'CREDIT', '9')])).rejects.toThrow('LEDGER_UNBALANCED');
    await expect(inTransaction([entry(id)])).rejects.toThrow('LEDGER_UNBALANCED');
    await expect(inTransaction([entry(id), line(id, 'DEBIT', '0'), line(id, 'CREDIT', '0')])).rejects.toThrow('amount_positive');
  });

  it('rejects changing posted records, even as the owner', async () => {
    await expect(inTransaction(['UPDATE app."JournalLine" SET "amount" = 1'])).rejects.toThrow('LEDGER_IMMUTABLE');
    await expect(inTransaction(['DELETE FROM app."JournalEntry"'])).rejects.toThrow(/LEDGER_IMMUTABLE|foreign key/);
    await expect(inTransaction([`UPDATE app."JournalEntry" SET "description" = 'edited'`])).rejects.toThrow('LEDGER_IMMUTABLE');
    await expect(inTransaction(['DELETE FROM app."AuditLog"'])).rejects.toThrow('LEDGER_IMMUTABLE');
    const { rows } = await owner.query('SELECT "id" FROM app."JournalEntry" LIMIT 1');
    await expect(inTransaction([line(rows[0].id, 'DEBIT', '5'), line(rows[0].id, 'CREDIT', '5')])).rejects.toThrow('posted entry');
  });

  it('denies the runtime role destructive operations', async () => {
    for (const sql of ['DELETE FROM app."JournalLine"', 'TRUNCATE app."JournalEntry" CASCADE', 'DROP TABLE app."AuditLog"',
      'ALTER TABLE app."JournalLine" DISABLE TRIGGER ALL']) {
      await expect(inTransaction([sql], true)).rejects.toThrow(/permission denied|must be owner/);
    }
  });
});

describe('monthly report', () => {
  it('counts each month once, with refunds reducing expenses', async () => {
    const report = async (month: string) => (await get(`/reports/monthly?month=${month}`).expect(200)).body;
    await post({ type: 'INCOME', accountId: ids.UBL, categoryId: ids.Salary, amount: '900', occurredOn: '2025-03-31', description: 'March pay' });
    await post({ type: 'EXPENSE', accountId: ids.UBL, categoryId: ids.Food, amount: '200', occurredOn: '2025-03-01', description: 'Food' });
    await post({ type: 'EXPENSE', accountId: ids.UBL, categoryId: ids.Bills, amount: '1000', occurredOn: '2025-03-15', description: 'Bill' });
    await post({ type: 'REFUND', accountId: ids.UBL, categoryId: ids.Food, amount: '50', occurredOn: '2025-03-20', description: 'Refund' });
    await post({ type: 'TRANSFER', fromAccountId: ids.UBL, toAccountId: ids.EasyPaisa, amount: '400', occurredOn: '2025-03-20', description: 'Move' });
    await post({ type: 'EXPENSE', accountId: ids.UBL, categoryId: ids.Food, amount: '7', occurredOn: '2025-04-01', description: 'April' });
    const march = await report('2025-03');
    expect(march).toMatchObject({ income: '900.00', expenses: '1150.00', savings: '-250.00' });
    expect(march.categories.map((c: { name: string }) => c.name)).toEqual(['Bills', 'Salary', 'Food']);
    expect(await report('2025-02')).toMatchObject({ income: '0.00', expenses: '0.00', categories: [] });
    await get('/reports/monthly?month=2025-13').expect(400);
    await http().get('/v1/reports/monthly?month=2025-03').expect(401);
  });
});

describe('reconciliation', () => {
  let account = '';
  const entry = (type: 'EXPENSE' | 'INCOME', amount: string, occurredOn: string) =>
    post({ type, accountId: account, categoryId: type === 'EXPENSE' ? ids.Food : ids.Salary, amount, occurredOn, description: 'r' });
  const reconcile = async (asOf: string, statementBalance: string) =>
    (await send('/reconciliations', { accountId: account, asOf, statementBalance }).expect(201)).body;
  const history = async () => (await get(`/reconciliations?accountId=${account}`).expect(200)).body;

  beforeAll(async () => {
    account = (await send('/accounts', { name: 'Recon Bank', kind: 'BANK' }).expect(201)).body.id;
    await send(`/accounts/${account}/opening-balance`, { amount: '1000', occurredOn: '2024-01-01' }).expect(201);
    await entry('EXPENSE', '100', '2024-01-10');
    await entry('EXPENSE', '5', '2024-02-02');
  });

  it('8. identifies a balance discrepancy, and shows when it is fixed', async () => {
    const result = await reconcile('2024-01-31', '850');
    expect(result).toMatchObject({ ledgerBalance: '900.00', difference: '-50.00', status: 'MISMATCHED', changedSince: false });
    await entry('EXPENSE', '50', '2024-01-20');
    expect((await history())[0]).toMatchObject({ ledgerBalance: '850.00', difference: '0.00', status: 'MATCHED', changedSince: true });
  });

  it('flags a match that a later back-dated entry breaks', async () => {
    expect(await reconcile('2024-02-29', '845')).toMatchObject({ status: 'MATCHED' });
    await entry('INCOME', '1', '2024-02-10');
    expect((await history())[0]).toMatchObject({ asOf: '2024-02-29', difference: '-1.00', status: 'MISMATCHED', changedSince: true });
  });

  it('accepts an overdrawn statement and rejects what cannot be reconciled', async () => {
    expect(await reconcile('2023-12-31', '-25.50')).toMatchObject({ ledgerBalance: '0.00', difference: '-25.50' });
    await send('/reconciliations', { accountId: ids.Food, asOf: '2024-01-31', statementBalance: '1' }).expect(400);
    await send('/reconciliations', { accountId: account, asOf: '2999-01-01', statementBalance: '1' }).expect(400);
    await send('/reconciliations', { accountId: account, asOf: '2024-01-31', statementBalance: 1 }).expect(400);
    await http().get('/v1/reconciliations').expect(401);
  });

  it('cannot be rewritten', async () => {
    await expect(owner.query('UPDATE app."Reconciliation" SET "statementBalance" = 0')).rejects.toThrow('LEDGER_IMMUTABLE');
    await expect(owner.query('DELETE FROM app."Reconciliation"')).rejects.toThrow('LEDGER_IMMUTABLE');
  });
});

describe('reports match an independently kept test ledger', () => {
  // A small seeded generator, so a failure can be repeated.
  let seed = 20261230;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const rupees = (p: number) => `${p < 0 ? '-' : ''}${Math.floor(Math.abs(p) / 100)}.${String(Math.abs(p) % 100).padStart(2, '0')}`;
  const months = ['2019-01', '2019-02', '2019-03', '2019-04'];
  type Move = { month: string; own: Record<string, number>; income: number; expense: number; opening: number; adjust: number };
  const moves: Move[] = [];
  let a = '', b = '', card = '';

  beforeAll(async () => {
    const make = async (name: string, kind: string) => (await send('/accounts', { name, kind }).expect(201)).body.id as string;
    [a, b, card] = [await make('Model bank', 'BANK'), await make('Model cash', 'CASH'), await make('Model debt', 'PAYABLE')];
    const blank = (month: string): Move => ({ month, own: {}, income: 0, expense: 0, opening: 0, adjust: 0 });

    for (const [id, value] of [[a, 5_000_00], [b, 700_00], [card, 900_00]] as const) {
      await send(`/accounts/${id}/opening-balance`, { amount: rupees(value), occurredOn: '2019-01-01' }).expect(201);
      moves.push({ ...blank('2019-01'), own: { [id]: value }, opening: id === card ? -value : value });
    }

    const posted: { id: string; move: Move }[] = [];
    for (let i = 0; i < 60; i++) {
      const month = months[random(months.length)];
      const occurredOn = `${month}-${String(1 + random(28)).padStart(2, '0')}`;
      const paisa = 1 + random(50_000);
      const amount = rupees(paisa);
      const asset = random(2) ? a : b;
      const other = asset === a ? b : a;
      const move = blank(month);
      const common = { amount, occurredOn, description: 'model' };
      let body: object;
      switch (random(7)) {
        case 0: body = { type: 'INCOME', accountId: asset, categoryId: ids.Salary, ...common }; move.own = { [asset]: paisa }; move.income = paisa; break;
        case 1: body = { type: 'EXPENSE', accountId: asset, categoryId: ids.Food, ...common }; move.own = { [asset]: -paisa }; move.expense = paisa; break;
        case 2: body = { type: 'EXPENSE', accountId: card, categoryId: ids.Bills, ...common }; move.own = { [card]: paisa }; move.expense = paisa; break;
        case 3: body = { type: 'REFUND', accountId: asset, categoryId: ids.Food, ...common }; move.own = { [asset]: paisa }; move.expense = -paisa; break;
        case 4:
          body = { type: 'TRANSFER', fromAccountId: asset, toAccountId: other, fee: '3', feeCategoryId: ids['Bank charges'], ...common };
          move.own = { [asset]: -paisa - 300, [other]: paisa }; move.expense = 300; break;
        case 5: body = { type: 'TRANSFER', fromAccountId: asset, toAccountId: card, ...common }; move.own = { [asset]: -paisa, [card]: -paisa }; break;
        default: body = { type: 'ADJUSTMENT', accountId: asset, direction: 'DECREASE', ...common }; move.own = { [asset]: -paisa }; move.adjust = -paisa;
      }
      posted.push({ id: (await post(body)).id, move });
      moves.push(move);
    }
    // Reverse some entries: the model simply forgets them.
    for (let i = 0; i < 8; i++) {
      const [victim] = posted.splice(random(posted.length), 1);
      await send(`/transactions/${victim.id}/reverse`, { reason: 'model' }).expect(201);
      moves.splice(moves.indexOf(victim.move), 1);
    }
  });

  const upTo = (month: string, id: string) => moves.filter((m) => m.month <= month).reduce((s, m) => s + (m.own[id] ?? 0), 0);
  const inMonth = (month: string, key: 'income' | 'expense' | 'opening' | 'adjust') =>
    moves.filter((m) => m.month === month).reduce((s, m) => s + m[key], 0);

  it.each(months)('monthly report for %s', async (month) => {
    const report = (await get(`/reports/monthly?month=${month}`).expect(200)).body;
    const worth = (m: string) => upTo(m, a) + upTo(m, b) - upTo(m, card);
    expect(report).toMatchObject({
      income: rupees(inMonth(month, 'income')),
      expenses: rupees(inMonth(month, 'expense')),
      closingNetWorth: rupees(worth(month)),
      openingBalances: rupees(inMonth(month, 'opening')),
      adjustments: rupees(inMonth(month, 'adjust')),
    });
    const paisa = (v: string) => Math.round(Number(v) * 100);
    expect(paisa(report.closingNetWorth) - paisa(report.openingNetWorth)).toBe(
      paisa(report.savings) + paisa(report.openingBalances) + paisa(report.adjustments),
    );
    for (const row of report.accounts) {
      expect(row.closing).toBe(rupees(upTo(month, row.id)));
      const sign = paisa(row.moneyIn) - paisa(row.moneyOut);
      expect(sign).toBe(paisa(row.closing) - paisa(row.opening));
    }
  });

  it('reconciles each account against the model', async () => {
    for (const id of [a, b, card]) {
      const res = await send('/reconciliations', { accountId: id, asOf: '2019-04-30', statementBalance: rupees(upTo('2019-04', id)) }).expect(201);
      expect(res.body.status).toBe('MATCHED');
    }
  });

  it('net worth history matches the model month by month', async () => {
    // The model lives in 2019, before every other test entry.
    const service = app.get((await import('../../src/reports/reports.service')).ReportsService);
    const { points } = await service.netWorth(4, '2019-04-30');
    expect(points.map((p) => [p.month, p.netWorth])).toEqual(
      months.map((m) => [m, rupees(upTo(m, a) + upTo(m, b) - upTo(m, card))]),
    );
  });

  it('net worth history ends at today’s net worth', async () => {
    const { points } = (await get('/reports/net-worth?months=36').expect(200)).body;
    expect(points).toHaveLength(36);
    expect(points[35].netWorth).toBe(await netWorth());
    await get('/reports/net-worth?months=0').expect(400);
  });
});

describe('accounting validation', () => {
  const validate = async () => (await get('/reports/validation').expect(200)).body;

  it('passes on the test ledger and lists what needs attention', async () => {
    const result = await validate();
    expect(result.checks.map((c: { ok: boolean }) => c.ok)).toEqual([true, true, true, true]);
    expect(result.ok).toBe(true);
    expect(result.warnings.join(' ')).toContain('has never been reconciled');
  });

  it('detects a damaged ledger', async () => {
    const id = randomUUID();
    const toggle = async (state: 'ENABLE' | 'DISABLE') => {
      for (const table of ['JournalEntry', 'JournalLine']) await owner.query(`ALTER TABLE app."${table}" ${state} TRIGGER USER`);
    };
    await toggle('DISABLE');
    try {
      await owner.query(`INSERT INTO app."JournalEntry" ("id","type","occurredOn","description","idempotencyKey","requestHash")
        VALUES ('${id}','EXPENSE','2024-01-01','damage','${id}','x')`);
      await owner.query(`INSERT INTO app."JournalLine" ("id","entryId","accountId","side","amount")
        VALUES ('${randomUUID()}','${id}','${ids.UBL}','DEBIT', 7)`);
      const result = await validate();
      expect(result.ok).toBe(false);
      expect(result.checks.filter((c: { ok: boolean }) => !c.ok).map((c: { id: string }) => c.id)).toEqual(['entries', 'trial', 'equation']);
    } finally {
      await owner.query(`DELETE FROM app."JournalLine" WHERE "entryId" = '${id}'`);
      await owner.query(`DELETE FROM app."JournalEntry" WHERE "id" = '${id}'`);
      await toggle('ENABLE');
    }
    expect((await validate()).ok).toBe(true);
  });
});

describe('financial management', () => {
  // Its own money account, so figures do not depend on earlier tests.
  let wallet = '';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
  const put = (path: string, body: object) => http().put(`/v1${path}`).auth(token, { type: 'bearer' }).send(body);
  const body = async (path: string) => (await get(path).expect(200)).body;

  beforeAll(async () => {
    wallet = (await send('/accounts', { name: 'Plan wallet', kind: 'WALLET' }).expect(201)).body.id;
    await send(`/accounts/${wallet}/opening-balance`, { amount: '500000', occurredOn: '2020-01-01' }).expect(201);
  });

  describe('budgets', () => {
    it('compares limits with ledger spending and copies them forward', async () => {
      await post({ type: 'EXPENSE', accountId: wallet, categoryId: ids.Transport, amount: '700', occurredOn: '2018-05-10', description: 'Fuel' });
      await post({ type: 'REFUND', accountId: wallet, categoryId: ids.Transport, amount: '100', occurredOn: '2018-05-11', description: 'Refund' });
      await put('/budgets', { categoryId: ids.Transport, month: '2018-05', limit: '500' }).expect(200);
      expect(await body('/budgets?month=2018-05')).toMatchObject({ limit: '500.00', spent: '600.00', items: [{ remaining: '-100.00', over: true }] });
      const june = (await send('/budgets/copy', { month: '2018-06' }).expect(201)).body;
      expect(june.items).toEqual([expect.objectContaining({ limit: '500.00', spent: '0.00', over: false })]);
      await http().delete(`/v1/budgets/${ids.Transport}/2018-06`).auth(token, { type: 'bearer' }).expect(204);
      expect((await body('/budgets?month=2018-06')).items).toEqual([]);
      await put('/budgets', { categoryId: ids.Salary, month: '2018-05', limit: '5' }).expect(400);
    });
  });

  describe('recurring items and salary', () => {
    let rule = '';
    const find = async () => (await body('/recurring')).find((r: { id: string }) => r.id === rule);

    beforeAll(async () => {
      const list = (await send('/recurring', {
        name: 'Rent', type: 'EXPENSE', amount: '20000', accountId: wallet, categoryId: ids.Bills, frequency: 'MONTHLY', startOn: '2020-01-31',
      }).expect(201)).body;
      rule = list.find((r: { name: string }) => r.name === 'Rent').id;
    });

    it('posts nothing by itself and records each due date once, in order', async () => {
      expect(await find()).toMatchObject({ nextDueOn: '2020-01-31', overdue: true, history: [] });
      const key = randomUUID();
      const first = (await send(`/recurring/${rule}/record`, { dueOn: '2020-01-31' }, key).expect(201)).body;
      expect((await send(`/recurring/${rule}/record`, { dueOn: '2020-01-31' }, key).expect(201)).body.id).toBe(first.id);
      await send(`/recurring/${rule}/record`, { dueOn: '2020-01-31' }).expect(409);
      await send(`/recurring/${rule}/record`, { dueOn: '2020-03-31' }).expect(409);
      expect((await find()).nextDueOn).toBe('2020-02-29');
      await send(`/recurring/${rule}/skip`, { dueOn: '2020-02-29' }).expect(204);
      expect((await find()).nextDueOn).toBe('2020-03-31');
    });

    it('makes a date due again when its entry is reversed', async () => {
      const entry = (await find()).history.find((h: { entryId: string | null }) => h.entryId);
      await send(`/transactions/${entry.entryId}/reverse`, { reason: 'wrong' }).expect(201);
      expect((await find()).nextDueOn).toBe('2020-01-31');
      await send(`/recurring/${rule}/record`, { dueOn: '2020-01-31', amount: '21000' }).expect(201);
      expect((await find()).nextDueOn).toBe('2020-03-31');
    });

    it('allows only one of two simultaneous records', async () => {
      const results = await Promise.all([1, 2].map(() => send(`/recurring/${rule}/record`, { dueOn: '2020-03-31' })));
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      await http().patch(`/v1/recurring/${rule}`).auth(token, { type: 'bearer' }).send({ active: false }).expect(200);
    });

    it('rejects impossible rules', async () => {
      const base = { name: 'Bad', amount: '1', accountId: wallet, frequency: 'MONTHLY', startOn: today };
      await send('/recurring', { ...base, type: 'EXPENSE' }).expect(400);
      await send('/recurring', { ...base, type: 'TRANSFER', toAccountId: ids.Food }).expect(400);
      await send('/recurring', { ...base, type: 'EXPENSE', categoryId: ids.Food, isSalary: true }).expect(400);
    });
  });

  describe('investments', () => {
    let id = '';
    let account = '';
    const view = () => body(`/investments/${id}`);

    beforeAll(async () => {
      const made = (await send('/investments', { name: 'Test certificate', category: 'Certificate', compliance: 'SHARIAH', maturityOn: '2030-01-01' }).expect(201)).body;
      id = made.id;
      account = made.accountId;
    });

    it('treats money invested as principal, not expense or profit', async () => {
      const before = await netWorth();
      await send(`/investments/${id}/contribute`, { accountId: wallet, amount: '100000', occurredOn: '2021-01-01' }).expect(201);
      expect(await netWorth()).toBe(before);
      expect(await view()).toMatchObject({ invested: '100000.00', bookValue: '100000.00', value: '100000.00', unrealized: '0.00', realized: '0.00' });
    });

    it('keeps unrealized change out of the ledger', async () => {
      const before = await netWorth();
      await put(`/investments/${id}/valuations`, { asOf: '2021-06-30', value: '112000' }).expect(200);
      expect(await view()).toMatchObject({ value: '112000.00', unrealized: '12000.00', valuationStale: false });
      expect(await netWorth()).toBe(before);
      const overview = await body('/reports/overview');
      expect(overview.unrealized).toBe('12000.00');
      expect(Number(overview.netWorth) - Number(overview.netWorthAtCost)).toBe(12000);
    });

    it('books realized gain and loss against principal, and keeps interest apart from profit', async () => {
      const gain = (await send(`/investments/${id}/redeem`, { accountId: wallet, proceeds: '44000', cost: '40000', occurredOn: '2021-07-01' }).expect(201)).body;
      expect(await view()).toMatchObject({ withdrawn: '40000.00', bookValue: '60000.00', realized: '4000.00', valuationStale: true });
      await send(`/investments/${id}/redeem`, { accountId: wallet, proceeds: '9000', cost: '10000', occurredOn: '2021-07-02' }).expect(201);
      expect((await view()).realized).toBe('3000.00');
      await send(`/investments/${id}/income`, { accountId: wallet, amount: '500', kind: 'PROFIT', occurredOn: '2021-07-03' }).expect(201);
      await send(`/investments/${id}/income`, { accountId: wallet, amount: '70', kind: 'INTEREST', occurredOn: '2021-07-03' }).expect(201);
      expect(await view()).toMatchObject({ profitReceived: '500.00', interestReceived: '70.00', realized: '3000.00', bookValue: '50000.00' });
      await send(`/transactions/${gain.id}/reverse`, { reason: 'x' }).expect(201);
      expect(await view()).toMatchObject({ realized: '-1000.00', bookValue: '90000.00' });
      await send(`/investments/${id}/redeem`, { accountId: wallet, proceeds: '1', cost: '90000.01', occurredOn: '2021-08-01' }).expect(409);
    });

    it('adds accounts made the old way to the list', async () => {
      const old = (await send('/accounts', { name: 'Old style fund', kind: 'INVESTMENT' }).expect(201)).body;
      expect((await body('/investments')).map((i: { accountId: string }) => i.accountId)).toEqual(expect.arrayContaining([account, old.id]));
    });
  });

  describe('committees', () => {
    const make = async (name: string, extra: object = {}) =>
      (await send('/committees', {
        name, installmentAmount: '10000', totalInstallments: 5, frequency: 'MONTHLY', startOn: '2022-01-10', expectedPayout: '50000', ...extra,
      }).expect(201)).body;
    const pay = (id: string, number: number, key?: string) =>
      send(`/committees/${id}/installments`, { number, accountId: wallet, occurredOn: '2022-02-01' }, key);
    const receive = (id: string, amount: string) => send(`/committees/${id}/payout`, { accountId: wallet, amount, occurredOn: '2022-03-01' });
    const view = (id: string) => body(`/committees/${id}`);

    it('tracks contributions, an early payout and the debt that follows', async () => {
      const { id } = await make('Office');
      const before = await netWorth();
      await pay(id, 1).expect(201);
      await pay(id, 2).expect(201);
      await pay(id, 2).expect(409);
      expect(await view(id)).toMatchObject({ paidInstallments: 2, remainingInstallments: 3, owedToYou: '20000.00', youOwe: '0.00' });
      await receive(id, '50000').expect(201);
      expect(await view(id)).toMatchObject({ actualPayout: '50000.00', actualPayoutOn: '2022-03-01', owedToYou: '0.00', youOwe: '30000.00' });
      expect(await netWorth()).toBe(before);
      await receive(id, '50000').expect(409);
      for (const n of [3, 4, 5]) await pay(id, n).expect(201);
      expect(await view(id)).toMatchObject({ remainingInstallments: 0, owedToYou: '0.00', youOwe: '0.00', next: null });
      expect(await netWorth()).toBe(before);
    });

    it('records a deduction as a fee and only reverses newest first', async () => {
      const { id } = await make('Family');
      const before = Number(await netWorth());
      const first = (await pay(id, 1).expect(201)).body;
      const payout = (await receive(id, '49000').expect(201)).body;
      expect(Number(await netWorth())).toBe(before - 1000);
      const later = (await pay(id, 2).expect(201)).body;
      await send(`/transactions/${first.id}/reverse`, { reason: 'x' }).expect(409);
      await send(`/transactions/${payout.id}/reverse`, { reason: 'x' }).expect(409);
      await send(`/transactions/${later.id}/reverse`, { reason: 'x' }).expect(201);
      await send(`/transactions/${payout.id}/reverse`, { reason: 'x' }).expect(201);
      expect(await view(id)).toMatchObject({ payoutReceived: false, actualPayout: null, paidInstallments: 1, owedToYou: '10000.00', youOwe: '0.00' });
    });

    it('starts from a committee already running', async () => {
      const running = await make('Running', { paidBefore: 3 });
      expect(running).toMatchObject({ paidInstallments: 3, owedToYou: '30000.00', next: { number: 4, dueOn: '2022-04-10' } });
      const taken = await make('Taken', { paidBefore: 1, payoutBefore: true });
      expect(taken).toMatchObject({ payoutReceived: true, youOwe: '40000.00', owedToYou: '0.00' });
      await receive(taken.id, '1').expect(409);
    });

    it('refuses a duplicate name without leaving anything behind', async () => {
      const count = async () => Number((await owner.query('SELECT count(*) FROM app."LedgerAccount"')).rows[0].count);
      const before = await count();
      await send('/committees', { name: 'Office', installmentAmount: '1', totalInstallments: 1, frequency: 'WEEKLY', startOn: today, expectedPayout: '1' }).expect(409);
      expect(await count()).toBe(before);
    });
  });

  describe('people', () => {
    let id = '';
    const act = (action: string, amount: string, key?: string) =>
      send(`/people/${id}/actions`, { action, accountId: wallet, amount, occurredOn: '2023-01-05' }, key);

    beforeAll(async () => {
      id = (await send('/people', { name: 'Sara' }).expect(201)).body.id;
    });

    it('keeps lending and borrowing out of income and expense', async () => {
      const before = await netWorth();
      await act('LEND', '3000').expect(201);
      await act('BORROW', '1000').expect(201);
      await act('RECEIVE_REPAYMENT', '1200').expect(201);
      await act('REPAY', '1000').expect(201);
      expect(await netWorth()).toBe(before);
      expect(await body(`/people/${id}`)).toMatchObject({ owesYou: '1800.00', youOwe: '0.00' });
      expect((await body(`/people/${id}`)).entries).toHaveLength(4);
      await act('RECEIVE_REPAYMENT', '1800.01').expect(409);
      await act('REPAY', '1').expect(409);
    });

    it('does not let two repayments overshoot', async () => {
      const results = await Promise.all([1, 2].map(() => act('RECEIVE_REPAYMENT', '1800')));
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    });

    it('also shows ordinary payments to the person', async () => {
      await post({ type: 'EXPENSE', accountId: wallet, categoryId: ids.Food, amount: '50', counterparty: 'Sara', occurredOn: '2023-01-06', description: 'Gift' });
      expect((await body(`/people/${id}`)).entries[0].description).toBe('Gift');
    });
  });

  describe('available to spend', () => {
    it('subtracts what is due before the next salary and the reserve', async () => {
      const day = (offset: number) => new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
      const before = (await put('/settings/reserve', { amount: '0' }).expect(200)).body;
      const base = { accountId: wallet, frequency: 'WEEKLY' };
      await send('/recurring', { ...base, name: 'Pay', type: 'INCOME', categoryId: ids.Salary, amount: '90000', startOn: day(10), isSalary: true }).expect(201);
      await send('/recurring', { ...base, name: 'Net', type: 'EXPENSE', categoryId: ids.Bills, amount: '3000', startOn: day(2) }).expect(201);
      await send('/recurring', { ...base, name: 'Later', type: 'EXPENSE', categoryId: ids.Bills, amount: '999', startOn: day(10) }).expect(201);
      await send('/recurring', { ...base, name: 'Shuffle', type: 'TRANSFER', toAccountId: ids.UBL, amount: '500', startOn: day(1) }).expect(201);
      const after = (await put('/settings/reserve', { amount: '2500' }).expect(200)).body;
      expect(after).toMatchObject({ until: day(10), untilSalary: true, reserve: '2500.00' });
      // Weekly bill due on days 2 and 9; the day-10 bill belongs to the next pay period.
      expect(after.obligations.filter((o: { label: string }) => o.label === 'Net').map((o: { dueOn: string }) => o.dueOn)).toEqual([day(2), day(9)]);
      expect(after.obligations.some((o: { label: string }) => o.label === 'Later' || o.label === 'Shuffle')).toBe(false);
      const expected = Number(after.liquid) - Number(after.obligationsTotal) - 2500;
      expect(Number(after.availableToSpend)).toBeCloseTo(expected, 2);
      expect(before.untilSalary).toBe(false);
    });
  });

  it('leaves the books balanced', async () => {
    expect((await body('/reports/validation')).ok).toBe(true);
  });

  it('protects planning links and the new routes', async () => {
    await expect(owner.query('DELETE FROM app."CommitteePayment"')).rejects.toThrow('LEDGER_IMMUTABLE');
    for (const path of ['/budgets?month=2018-05', '/recurring', '/investments', '/committees', '/people', '/reports/overview']) {
      await http().get(`/v1${path}`).expect(401);
    }
  });
});

describe('statement imports', () => {
  let bank = '';
  const csv = (lines: string[]) => Buffer.from(['Date,Description,Amount,Balance', ...lines].join('\n'));
  const FIRST = [
    '01/02/2017,Salary February,50000,60000',
    '03/02/2017,ATM cash withdrawal,-2000,58000',
    '04/02/2017,Tea stall,-50,57950',
    '04/02/2017,Tea stall,-50,57900',
    '05/02/2017,SMS charges,-100,57800',
  ];
  const upload = async (content: Buffer, account = bank, fileName = 's.csv') =>
    (await send('/imports', { accountId: account, fileName, contentBase64: content.toString('base64') }).expect(201)).body;
  const map = async (up: { id: string; mapping: object }) =>
    (await http().put(`/v1/imports/${up.id}/mapping`).auth(token, { type: 'bearer' }).send(up.mapping).expect(200)).body;
  const open = async (content: Buffer, account = bank) => map(await upload(content, account));
  const assign = async (id: string, input: object, status = 200) =>
    (await http().patch(`/v1/imports/${id}/rows`).auth(token, { type: 'bearer' }).send(input).expect(status)).body;
  const act = async (id: string, what: 'confirm' | 'undo') =>
    (await http().post(`/v1/imports/${id}/${what}`).auth(token, { type: 'bearer' }).expect(200)).body;
  const fill = async (id: string) => {
    await assign(id, { scope: 'ALL_UNASSIGNED_IN', categoryId: ids['Other income'] });
    await assign(id, { scope: 'ALL_UNASSIGNED_OUT', categoryId: ids.Food });
  };
  const count = async () => Number((await owner.query('SELECT count(*) FROM app."JournalEntry"')).rows[0].count);
  const newAccount = async (name: string) => (await send('/accounts', { name, kind: 'BANK' }).expect(201)).body.id as string;

  beforeAll(async () => {
    bank = await newAccount('Import bank');
  });

  let firstBatch = '';
  it('previews with suggestions and posts nothing', async () => {
    const before = await count();
    const preview = await open(csv(FIRST));
    firstBatch = preview.id;
    expect(await count()).toBe(before);
    expect(preview.summary).toMatchObject({ total: 5, toImport: 5, needCategory: 2, duplicates: 0 });
    expect(preview.rows[1]).toMatchObject({ note: 'Looks like a cash withdrawal', otherAccountId: ids['Cash in Hand'] });
    expect(preview.rows[4].categoryId).toBe(ids['Bank charges']);
    expect(preview.suggestedOpening).toEqual({ asOf: '2017-01-31', amount: '10000.00' });
    expect(preview.statementClosing).toEqual({ asOf: '2017-02-05', amount: '57800.00' });
    await http().post(`/v1/imports/${firstBatch}/confirm`).auth(token, { type: 'bearer' }).expect(409);
  });

  it('imports after confirmation and agrees with the statement balance', async () => {
    await send(`/accounts/${bank}/opening-balance`, { amount: '10000', occurredOn: '2017-01-31' }).expect(201);
    const cash = await balance('Cash in Hand');
    await fill(firstBatch);
    expect(await act(firstBatch, 'confirm')).toMatchObject({ posted: 5, remaining: 0, failed: [] });
    expect(await balance('Import bank')).toBe('57800.00');
    expect(Number(await balance('Cash in Hand'))).toBe(Number(cash) + 2000);
  });

  it('6. does not duplicate records when the same statement is imported again', async () => {
    const before = await count();
    const again = await open(csv(FIRST));
    expect(again.summary).toMatchObject({ duplicates: 5, toImport: 0, skipped: 5 });
    expect(await act(again.id, 'confirm')).toMatchObject({ posted: 0, remaining: 0 });
    await assign(again.id, { scope: 'ONE', rowId: again.rows[0].id, decision: 'IMPORT', categoryId: ids.Salary });
    expect(await act(again.id, 'confirm')).toMatchObject({ posted: 0, failed: [{ reason: 'Already imported' }] });
    expect(await count()).toBe(before);
    expect(await balance('Import bank')).toBe('57800.00');
  });

  it('adds only the new lines of an overlapping statement, remembering categories', async () => {
    const next = await open(csv([...FIRST.slice(2), '01/03/2017,Salary February,50000,107800']));
    expect(next.summary).toMatchObject({ duplicates: 3, toImport: 1, needCategory: 0 });
    expect(next.rows[3]).toMatchObject({ note: 'Same as last time', categoryId: ids.Salary });
    expect(await act(next.id, 'confirm')).toMatchObject({ posted: 1 });
  });

  it('links a payment already entered by hand instead of adding it twice', async () => {
    const manual = await post({ type: 'EXPENSE', accountId: bank, categoryId: ids.Bills, amount: '700', occurredOn: '2017-03-10', description: 'Electricity' });
    const preview = await open(csv(['11/03/2017,K-ELECTRIC BILL,-700,107100']));
    expect(preview.rows[0]).toMatchObject({ status: 'MATCH', decision: 'LINK', matchEntryId: manual.id });
    const before = await count();
    expect(await act(preview.id, 'confirm')).toMatchObject({ linked: 1, posted: 0 });
    expect(await count()).toBe(before);
    await expect(owner.query('UPDATE app."ImportRow" SET "note" = \'x\' WHERE "entryId" IS NOT NULL')).rejects.toThrow('LEDGER_IMMUTABLE');
    await expect(owner.query('DELETE FROM app."ImportRow" WHERE "entryId" IS NOT NULL')).rejects.toThrow('LEDGER_IMMUTABLE');
    await http().delete(`/v1/imports/${preview.id}`).auth(token, { type: 'bearer' }).expect(409);
  });

  it('excludes lines the opening balance already contains, and refuses a double-counting opening', async () => {
    const preview = await open(csv(['30/01/2017,Old payment,-10,0', '15/03/2017,New payment,-10,0']));
    expect(preview.openingDate).toBe('2017-01-31');
    expect(preview.rows.map((r: { status: string }) => r.status)).toEqual(['BEFORE_CUTOFF', 'NEW']);
    await assign(preview.id, { scope: 'ONE', rowId: preview.rows[0].id, decision: 'IMPORT' }, 400);
    await http().delete(`/v1/imports/${preview.id}`).auth(token, { type: 'bearer' }).expect(204);

    const other = await newAccount('Late opening');
    await post({ type: 'INCOME', accountId: other, categoryId: ids.Salary, amount: '5', occurredOn: '2017-01-05', description: 'x' });
    await send(`/accounts/${other}/opening-balance`, { amount: '1', occurredOn: '2017-01-31' }).expect(409);
    await send(`/accounts/${other}/opening-balance`, { amount: '1', occurredOn: '2017-01-01' }).expect(201);
  });

  it('cannot post the same file twice through two previews at once', async () => {
    const account = await newAccount('Race bank');
    const file = csv(['01/04/2017,One,-1,0', '02/04/2017,Two,-2,0']);
    const [a, b] = [await open(file, account), await open(file, account)];
    await fill(a.id);
    await fill(b.id);
    const before = await count();
    const [x, y] = await Promise.all([act(a.id, 'confirm'), act(b.id, 'confirm')]);
    expect(x.posted + y.posted).toBe(2);
    expect(await count()).toBe(before + 2);
  });

  it('saves a long statement in several steps and can undo it', async () => {
    const account = await newAccount('Long bank');
    const file = csv(Array.from({ length: 45 }, (_, i) => `${String((i % 28) + 1).padStart(2, '0')}/05/2017,Item ${i},-1,0`));
    const preview = await open(file, account);
    await fill(preview.id);
    expect(await act(preview.id, 'confirm')).toMatchObject({ posted: 20, remaining: 25 });
    expect(await act(preview.id, 'confirm')).toMatchObject({ posted: 20, remaining: 5 });
    expect(await act(preview.id, 'confirm')).toMatchObject({ posted: 5, remaining: 0 });
    expect(await balance('Long bank')).toBe('-45.00');
    expect(await act(preview.id, 'undo')).toMatchObject({ reversed: 20, remaining: 25 });
    await act(preview.id, 'undo');
    expect(await act(preview.id, 'undo')).toMatchObject({ reversed: 5, remaining: 0 });
    expect(await balance('Long bank')).toBe('0.00');
    expect((await open(file, account)).summary).toMatchObject({ duplicates: 0, toImport: 45 });
  });

  it('accepts Excel and PDF files, and a large upload', async () => {
    const account = await newAccount('File bank');
    const { samplePdf } = await import('../fixtures/pdf');
    const pdf = await map(await upload(samplePdf(), account, 's.pdf'));
    expect(pdf.rows.map((r: { amount: string }) => r.amount)).toEqual(['50000.00', '-2000.00', '-25.50']);
    const xlsx = await map(await upload(readFileSync(join(__dirname, '../fixtures/statement.xlsx')), account, 's.xlsx'));
    expect(xlsx.rows.map((r: { amount: string }) => r.amount)).toEqual(['50000.00', '-2000.10']);
    const big = csv(Array.from({ length: 2900 }, (_, i) => `01/06/2017,${'long description '.repeat(4)}${i},-1,0`));
    expect(big.length).toBeGreaterThan(200_000);
    expect((await upload(big, account)).rowCount).toBe(2901);
  });

  it('refuses bad requests', async () => {
    await send('/imports', { accountId: ids.Food, fileName: 'x.csv', contentBase64: 'QSxC' }).expect(400);
    const up = await upload(csv(FIRST));
    await http().put(`/v1/imports/${up.id}/mapping`).auth(token, { type: 'bearer' }).send({ ...up.mapping, date: 40 }).expect(400);
    await http().put(`/v1/imports/${up.id}/mapping`).auth(token, { type: 'bearer' }).send({ ...up.mapping, debit: 1, credit: 2 }).expect(400);
    await http().get('/v1/imports').expect(401);
    expect((await get('/imports').expect(200)).body.length).toBeGreaterThan(3);
    expect((await get('/reports/validation').expect(200)).body.ok).toBe(true);
  });
});

describe('automation', () => {
  let wallet = '';
  let naya = '';
  let ubl = '';
  const confirm = (id: string, body: object, key?: string) => send(`/suggestions/${id}/confirm`, body, key);
  const pending = async () => (await get('/suggestions').expect(200)).body;
  const count = async () => Number((await owner.query('SELECT count(*) FROM app."JournalEntry"')).rows[0].count);
  const entriesOn = async (date: string) =>
    (await get(`/transactions?from=${date}&to=${date}&limit=100`).expect(200)).body.items;
  const item = (text: string, extra: object = {}) => ({ app: 'app.com.brd', title: 'UBL Digital', text, postedAt: '2016-03-05T07:00:00.000Z', ...extra });

  beforeAll(async () => {
    wallet = (await send('/accounts', { name: 'Auto wallet', kind: 'WALLET' }).expect(201)).body.id;
    naya = (await send('/accounts', { name: 'Auto NayaPay', kind: 'WALLET' }).expect(201)).body.id;
    ubl = (await send('/accounts', { name: 'Auto UBL', kind: 'BANK' }).expect(201)).body.id;
  });

  it('sends unreadable alerts to Review inbox, without posting or keeping codes', async () => {
    const before = await count();
    const items = [item('PKR 450 at Careem', { accountId: wallet }), item('Your OTP for Rs 9 is 998877')];
    expect((await send('/suggestions/notifications', { items }).expect(201)).body).toEqual({ posted: 0, review: 1, repeated: 0, ignored: 1 });
    expect((await send('/suggestions/notifications', { items }).expect(201)).body).toEqual({ posted: 0, review: 0, repeated: 1, ignored: 1 });
    expect(await count()).toBe(before);
    const rows = await pending();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amount: '450.00', moneyIn: false, categoryId: ids.Transport, accountId: wallet, occurredOn: '2016-03-05' });
    expect(JSON.stringify((await owner.query('SELECT * FROM app."Suggestion"')).rows)).not.toContain('998877');
  });

  it('records once when confirmed, even if confirmed twice at once', async () => {
    const [s] = await pending();
    const body = { accountId: wallet, categoryId: ids.Transport, amount: '450', occurredOn: '2016-03-05', description: 'Careem', moneyIn: false };
    const before = await count();
    const results = await Promise.all([confirm(s.id, body), confirm(s.id, body)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await count()).toBe(before + 1);
    expect(await balance('Auto wallet')).toBe('-450.00');
    expect(await pending()).toHaveLength(0);
  });

  it('reads a receipt, warns about a possible duplicate and can be rejected', async () => {
    const made = (await send('/suggestions/receipt', { lines: ['Careem', 'Date 05/03/2016', 'Total 450.00'] }).expect(201)).body;
    expect(made).toMatchObject({ amount: '450.00', status: 'PENDING' });
    expect((await pending())[0].possibleDuplicate).toContain('Careem');
    await send(`/suggestions/${made.id}/reject`, {}).expect(204);
    await send(`/suggestions/${made.id}/reject`, {}).expect(409);
  });

  it('auto-posts an external credit and merchant debits, using rules then Uncategorized', async () => {
    const before = await count();
    const body = (await send('/suggestions/notifications', {
      items: [
        item('You have received Rs. 1500 from Ali Raza. New balance is Rs 3,000', {
          app: 'pk.com.telenor.phoenix', title: 'Easypaisa', accountId: naya, postedAt: '2016-04-10T07:00:00.000Z',
        }),
        item('PKR 2,500.00 debited from your account 0123456789012 at KFC Clifton on 05-01-2027. Avl Bal PKR 90,000.00', {
          accountId: ubl, postedAt: '2016-04-10T07:01:00.000Z',
        }),
        item('PKR 200.00 debited from your account at Zara Clifton on 05-01-2027', {
          accountId: ubl, postedAt: '2016-04-10T07:02:00.000Z',
        }),
      ],
    }).expect(201)).body;
    expect(body).toEqual({ posted: 3, review: 0, repeated: 0, ignored: 0 });
    expect(await count()).toBe(before + 3);
    expect(await pending()).toHaveLength(0);
    expect(await balance('Auto NayaPay')).toBe('1500.00');
    expect(await balance('Auto UBL')).toBe('-2700.00');

    const entries = await entriesOn('2016-04-10');
    const income = entries.find((e: { type: string }) => e.type === 'INCOME');
    expect(income).toMatchObject({ description: 'From Ali Raza', counterparty: 'Ali Raza', occurredOn: '2016-04-10' });
    expect(income.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ accountId: naya, accountName: 'Auto NayaPay', side: 'DEBIT', amount: '1500.00' }),
      expect.objectContaining({ accountName: 'Uncategorized', side: 'CREDIT', amount: '1500.00' }),
    ]));

    const merchant = entries.find((e: { description: string }) => e.description === 'To KFC Clifton');
    expect(merchant).toMatchObject({ type: 'EXPENSE', counterparty: 'KFC Clifton' });
    expect(merchant.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ accountId: ubl, accountName: 'Auto UBL', side: 'CREDIT', amount: '2500.00' }),
      expect.objectContaining({ accountId: ids.Food, accountName: 'Food', side: 'DEBIT', amount: '2500.00' }),
    ]));

    const fallback = entries.find((e: { description: string }) => e.description === 'To Zara Clifton');
    expect(fallback).toMatchObject({ type: 'EXPENSE', counterparty: 'Zara Clifton' });
    expect(fallback.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ accountId: ubl, accountName: 'Auto UBL', side: 'CREDIT', amount: '200.00' }),
      expect.objectContaining({ accountName: 'Uncategorized', side: 'DEBIT', amount: '200.00' }),
    ]));
  });

  it('pairs a NayaPay debit and UBL credit into one transfer', async () => {
    const debit = item('Rs 5,000.00 debited from your NayaPay account.', {
      app: 'com.nayapay.app', title: 'NayaPay', accountId: naya, postedAt: '2016-04-11T08:00:00.000Z',
    });
    const credit = (postedAt: string) => item('Rs 5,000.00 credited to your UBL account from NayaPay.', {
      accountId: ubl, postedAt,
    });

    expect((await send('/suggestions/notifications', { items: [debit] }).expect(201)).body)
      .toEqual({ posted: 1, review: 0, repeated: 0, ignored: 0 });
    expect(await balance('Auto NayaPay')).toBe('-3500.00');
    expect((await send('/suggestions/notifications', { items: [credit('2016-04-11T08:01:00.000Z')] }).expect(201)).body)
      .toEqual({ posted: 1, review: 0, repeated: 0, ignored: 0 });
    expect(await balance('Auto NayaPay')).toBe('-3500.00');
    expect(await balance('Auto UBL')).toBe('2300.00');
    expect(await pending()).toHaveLength(0);

    const entries = await entriesOn('2016-04-11');
    const transfers = entries.filter((e: { type: string }) => e.type === 'TRANSFER');
    expect(transfers).toHaveLength(1);
    const transfer = transfers[0];
    expect(transfer).toMatchObject({ occurredOn: '2016-04-11', description: 'Transfer: Auto NayaPay → Auto UBL' });
    expect(transfer.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ accountId: naya, accountName: 'Auto NayaPay', side: 'CREDIT', amount: '5000.00' }),
      expect.objectContaining({ accountId: ubl, accountName: 'Auto UBL', side: 'DEBIT', amount: '5000.00' }),
    ]));
    const original = entries.find((e: { type: string; description: string }) => e.type === 'EXPENSE' && e.description === 'NayaPay');
    expect(original.reversedById).toBeTruthy();
    expect(entries.find((e: { reversalOfId: string | null }) => e.reversalOfId === original.id))
      .toMatchObject({ type: 'REVERSAL', description: 'Reversal: paired as a transfer' });

    const linked = await owner.query('SELECT "status", "entryId" FROM app."Suggestion" WHERE "entryId" = $1', [transfer.id]);
    expect(linked.rows).toHaveLength(2);
    expect(linked.rows.every((r) => r.status === 'CONFIRMED' && r.entryId === transfer.id)).toBe(true);

    // A later alert for the same movement links to the existing transfer instead of posting again.
    expect((await send('/suggestions/notifications', { items: [credit('2016-04-11T08:02:30.000Z')] }).expect(201)).body)
      .toEqual({ posted: 1, review: 0, repeated: 0, ignored: 0 });
    expect((await entriesOn('2016-04-11')).filter((e: { type: string }) => e.type === 'TRANSFER')).toHaveLength(1);
    expect(await balance('Auto NayaPay')).toBe('-3500.00');
    expect(await balance('Auto UBL')).toBe('2300.00');
  });

  it('suppresses duplicate alerts by bank reference and by minute bucket', async () => {
    const before = await count();
    const withRef = (postedAt: string) => item('You have received Rs. 1,000 from Sana. Ref: EP-12345678. New balance is Rs 4,000', {
      app: 'pk.com.telenor.phoenix', title: 'Easypaisa', accountId: naya, postedAt,
    });
    expect((await send('/suggestions/notifications', { items: [withRef('2016-04-12T09:00:00.000Z')] }).expect(201)).body)
      .toEqual({ posted: 1, review: 0, repeated: 0, ignored: 0 });
    expect(await count()).toBe(before + 1);
    expect((await send('/suggestions/notifications', { items: [withRef('2016-04-12T09:10:00.000Z')] }).expect(201)).body)
      .toEqual({ posted: 0, review: 0, repeated: 1, ignored: 0 });
    expect(await count()).toBe(before + 1);

    const noRef = (postedAt: string) => item('You have received Rs. 300 from Sana. New balance is Rs 4,300', {
      app: 'pk.com.telenor.phoenix', title: 'Easypaisa', accountId: naya, postedAt,
    });
    expect((await send('/suggestions/notifications', { items: [noRef('2016-04-12T09:20:00.000Z')] }).expect(201)).body)
      .toEqual({ posted: 1, review: 0, repeated: 0, ignored: 0 });
    expect(await count()).toBe(before + 2);
    expect((await send('/suggestions/notifications', { items: [noRef('2016-04-12T09:20:45.000Z')] }).expect(201)).body)
      .toEqual({ posted: 0, review: 0, repeated: 1, ignored: 0 });
    expect(await count()).toBe(before + 2);
    expect(await balance('Auto NayaPay')).toBe('-2200.00');
    expect(await pending()).toHaveLength(0);
  });

  it('keeps alerts from an unknown app for review', async () => {
    const before = await count();
    const body = (await send('/suggestions/notifications', {
      items: [item('Rs 300 debited from your account at Zara Clifton', {
        app: 'com.example.unknown', title: 'Shop', accountId: wallet, postedAt: '2016-04-13T07:00:00.000Z',
      })],
    }).expect(201)).body;
    expect(body).toEqual({ posted: 0, review: 1, repeated: 0, ignored: 0 });
    expect(await count()).toBe(before);
    const rows = await pending();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amount: '300.00', moneyIn: false, accountId: wallet, occurredOn: '2016-04-13', description: 'To Zara Clifton',
    });
    await send(`/suggestions/${rows[0].id}/reject`, {}).expect(204);
    expect(await pending()).toHaveLength(0);
  });

  it('suggests monthly bills and combines a two-sided transfer', async () => {
    const other = (await send('/accounts', { name: 'Auto bank', kind: 'BANK' }).expect(201)).body.id;
    const day = (monthsAgo: number) => {
      const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date()).split('-').map(Number);
      return new Date(Date.UTC(y, m - 1 - monthsAgo, 1)).toISOString().slice(0, 10);
    };
    for (const n of [3, 2, 1]) {
      await post({ type: 'EXPENSE', accountId: wallet, categoryId: ids.Bills, amount: '1500', occurredOn: day(n), description: 'Gym membership' });
    }
    const out = await post({ type: 'EXPENSE', accountId: other, categoryId: ids['Other expense'], amount: '777', occurredOn: day(1), description: 'To wallet' });
    const into = await post({ type: 'INCOME', accountId: wallet, categoryId: ids['Other income'], amount: '777', occurredOn: day(1), description: 'From bank' });
    const hints = (await get('/automation/hints').expect(200)).body;
    expect(hints.recurring).toEqual([expect.objectContaining({ name: 'Gym membership', amount: '1500.00' })]);
    expect(hints.transfers).toEqual(expect.arrayContaining([expect.objectContaining({ expenseId: out.id, incomeId: into.id })]));
    const worth = await netWorth();
    const merged = (await send('/automation/merge-transfer', { expenseId: out.id, incomeId: into.id }).expect(201)).body;
    expect(merged.type).toBe('TRANSFER');
    expect(await netWorth()).toBe(worth);
    expect(await balance('Auto bank')).toBe('-777.00');
    await send('/automation/merge-transfer', { expenseId: out.id, incomeId: into.id }).expect(409);
  });

  it('writes insights from exact figures', async () => {
    const report = (await get('/reports/insights?month=2016-03').expect(200)).body;
    expect(report.items[0].text).toBe('Income Rs 0, spending Rs 450, saved -Rs 450.');
  });
});

describe('assistant', () => {
  // A stand-in AI service that follows a script, so no real provider or key is needed.
  let server: import('node:http').Server;
  let script: ((body: any) => object)[] = [];
  const seen: any[] = [];
  const ask = (content: string) =>
    http().post('/v1/assistant/messages').auth(token, { type: 'bearer' }).send({ messages: [{ role: 'user', content }] });
  const calls = (name: string, input: object) => () => ({ content: [{ type: 'tool_use', id: 't1', name, input }] });
  const says = (text: string) => () => ({ content: [{ type: 'text', text }] });

  beforeAll(async () => {
    const { createServer } = await import('node:http');
    server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw);
        seen.push(body);
        const step = script.shift();
        res.writeHead(step ? 200 : 500, { 'content-type': 'application/json' });
        res.end(JSON.stringify(step ? step(body) : {}));
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { AssistantService } = await import('../../src/assistant/assistant');
    const { providerFrom } = await import('../../src/assistant/providers');
    const port = (server.address() as { port: number }).port;
    (app.get(AssistantService) as unknown as { provider: unknown }).provider =
      providerFrom({ AI_PROVIDER: 'anthropic', AI_API_KEY: 'test', AI_BASE_URL: `http://127.0.0.1:${port}` });
  });
  afterAll(() => server.close());

  it('answers from tool data and reports figures it cannot verify', async () => {
    let real = '';
    script = [
      calls('get_accounts', {}),
      (body) => {
        const data = JSON.parse(body.messages.at(-1).content[0].content);
        real = data.accounts.find((a: { name: string }) => a.name === 'UBL').balance;
        return { content: [{ type: 'text', text: `UBL has Rs ${real}. Last year you had Rs 987,654.` }] };
      },
    ];
    const res = (await ask('How much is in UBL?').expect(200)).body;
    expect(res.used).toEqual(['get_accounts']);
    expect(res.unverified).toEqual(['Rs 987,654']);
    expect(seen.at(-2).tools.map((t: { name: string }) => t.name)).toContain('get_overview');
  });

  it('can only propose, never record', async () => {
    const before = Number((await owner.query('SELECT count(*) FROM app."JournalEntry"')).rows[0].count);
    script = [calls('propose_transaction', { type: 'EXPENSE', amount: '321', account: 'UBL', category: 'Food', description: 'Lunch' }), says('Added to your inbox.')];
    const res = (await ask('Add lunch 321 from UBL').expect(200)).body;
    expect(res.proposals).toBe(1);
    expect(Number((await owner.query('SELECT count(*) FROM app."JournalEntry"')).rows[0].count)).toBe(before);
    expect((await get('/suggestions').expect(200)).body[0]).toMatchObject({ source: 'ASSISTANT', amount: '321.00' });
  });

  it('rejects unknown tools and bad input, and survives a failing service', async () => {
    script = [calls('delete_everything', {}), calls('get_month_report', { month: 'x' }), says('I cannot do that.')];
    const res = (await ask('Delete all').expect(200)).body;
    expect(res.used).toEqual([]);
    expect(seen.at(-1).messages.at(-1).content[0]).toMatchObject({ is_error: true });
    script = [];
    await ask('again').expect(502);
    await http().post('/v1/assistant/messages').send({}).expect(401);
  });
});

it('limits repeated login attempts', async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) {
    statuses.push((await http().post('/v1/auth/login').send({ email, password: 'wrong' })).status);
  }
  expect(statuses).toContain(401);
  expect(statuses).toContain(429);
});
