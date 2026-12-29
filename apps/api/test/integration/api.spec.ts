import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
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

  it('rotates refresh tokens and ends the session family on reuse', async () => {
    const first = await login();
    const second = (await http().post('/v1/auth/refresh').send({ refreshToken: first.refreshToken }).expect(200)).body;
    await http().post('/v1/auth/refresh').send({ refreshToken: first.refreshToken }).expect(401);
    await http().post('/v1/auth/refresh').send({ refreshToken: second.refreshToken }).expect(401);
    await http().get('/v1/accounts').auth(second.accessToken, { type: 'bearer' }).expect(401);
  });

  it('logout ends the session at once', async () => {
    const other = await login();
    await http().post('/v1/auth/logout').auth(other.accessToken, { type: 'bearer' }).expect(204);
    await http().get('/v1/accounts').auth(other.accessToken, { type: 'bearer' }).expect(401);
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

it('limits repeated login attempts', async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) {
    statuses.push((await http().post('/v1/auth/login').send({ email, password: 'wrong' })).status);
  }
  expect(statuses).toContain(401);
  expect(statuses).toContain(429);
});
