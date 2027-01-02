import { ApiError, createApiClient, normalizeServerUrl, RetryableError, SessionError, type Tokens } from '../src/lib/api';
import { describeEntry } from '../src/lib/entry-view';
import { formatMoney, sum, toPaisa } from '../src/lib/money';
import { shiftMonth, today } from '../src/lib/dates';
import { createQueue, type Pending } from '../src/lib/queue';
import { createSecureJson } from '../src/lib/secure-json';
import { buildPayload, emptyForm, formSchema } from '../src/features/transaction-form';
import type { Entry, Reconciliation } from '../src/lib/types';
import { adjustmentParams, explain, parseStatement, searchFrom } from '../src/features/reconcile';
import { buildBody, keyFor, type FieldSpec } from '../src/features/action';
import { columnOptions, saveAll, withAmountMode } from '../src/features/import';
import { toBatches } from '../src/features/capture';
import { computeReminders } from '../src/features/reminders';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

const reply = (status: number, body: unknown = {}) =>
  ({ status, ok: status < 300, json: async () => body }) as Response;

function client(handler: (url: string, init: RequestInit) => Promise<Response> | Response) {
  const state: { tokens: Tokens | null; expired: boolean } = { tokens: { accessToken: 'a1', refreshToken: 'r1' }, expired: false };
  const calls: string[] = [];
  const api = createApiClient({
    getBaseUrl: () => 'https://x.test',
    getTokens: () => state.tokens,
    saveTokens: async (t) => { state.tokens = t; },
    onSessionExpired: async () => { state.expired = true; state.tokens = null; },
    fetch: (async (url: string, init: RequestInit) => { calls.push(url); return handler(url, init); }) as typeof fetch,
  });
  return { api, state, calls };
}
const auth = (init: RequestInit) => (init.headers as Record<string, string>).Authorization;

describe('money and dates', () => {
  it('adds without floating point and formats', () => {
    expect(sum(['0.10', '0.20'])).toBe('0.30');
    expect(sum(['-5.00', '2.50'])).toBe('-2.50');
    expect(toPaisa('999999999999999.99').toString()).toBe('99999999999999999');
    expect(formatMoney('1234567.50')).toBe('Rs 1,234,567.50');
    expect(formatMoney('-1000.00')).toBe('-Rs 1,000');
  });
  it('uses Pakistan dates and shifts months across years', () => {
    expect(today(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
  });
});

describe('API client', () => {
  it('refreshes once when several requests expire together', async () => {
    const { api, calls, state } = client((url, init) => {
      if (url.endsWith('/auth/refresh')) return reply(200, { accessToken: 'a2', refreshToken: 'r2' });
      return auth(init) === 'Bearer a2' ? reply(200, { ok: true }) : reply(401);
    });
    await Promise.all([api('GET', '/a'), api('GET', '/b'), api('GET', '/c')]);
    expect(calls.filter((c) => c.endsWith('/auth/refresh'))).toHaveLength(1);
    expect(state.tokens?.refreshToken).toBe('r2');
  });
  it('signs out only when the server rejects the refresh token', async () => {
    const rejected = client(() => reply(401));
    await expect(rejected.api('GET', '/a')).rejects.toThrow(SessionError);
    expect(rejected.state.expired).toBe(true);

    const offline = client((url) => {
      if (url.endsWith('/auth/refresh')) throw new Error('offline');
      return reply(401);
    });
    await expect(offline.api('GET', '/a')).rejects.toThrow(RetryableError);
    expect(offline.state.expired).toBe(false);
  });
  it('separates refusals from failures worth retrying', async () => {
    await expect(client(() => reply(400, { errors: [{ path: 'amount', message: 'bad' }] })).api('POST', '/t')).rejects.toThrow('amount: bad');
    await expect(client(() => reply(503)).api('POST', '/t')).rejects.toThrow(RetryableError);
    await expect(client(() => reply(200, null)).api('GET', '/t')).rejects.toThrow(ApiError);
  });
  it('requires https outside development', () => {
    expect(normalizeServerUrl(' https://a.example/v1/ ', false)).toBe('https://a.example');
    expect(() => normalizeServerUrl('http://192.168.1.2:3000', false)).toThrow('https');
    expect(normalizeServerUrl('http://10.0.2.2:3000', true)).toBe('http://10.0.2.2:3000');
  });
});

describe('offline queue', () => {
  const payload = buildPayload(emptyForm('2026-12-29', { amount: '10', accountId: A, categoryId: B }), 'Food');
  function setup(send: (key: string) => Promise<void>) {
    let saved: Pending[] = [];
    const sent: string[] = [];
    const queue = createQueue(
      { load: async () => saved.map((p) => ({ ...p })), save: async (items) => { saved = items; } },
      async (_, key) => { sent.push(key); await send(key); },
    );
    return { queue, sent, items: () => saved };
  }

  it('keeps an entry when offline and resends it with the same key', async () => {
    let online = false;
    const q = setup(async () => { if (!online) throw new RetryableError('offline'); });
    expect(await q.queue.submit(payload, 'key-0001', 'x')).toBe('queued');
    await q.queue.flush();
    expect(q.items()).toHaveLength(1);
    online = true;
    await Promise.all([q.queue.flush(), q.queue.flush()]);
    expect(q.items()).toHaveLength(0);
    expect(q.sent).toEqual(['key-0001', 'key-0001', 'key-0001']);
  });
  it('does not queue an entry the server refuses', async () => {
    const q = setup(async () => { throw new ApiError(400, 'no'); });
    await expect(q.queue.submit(payload, 'key-0001', 'x')).rejects.toThrow('no');
    expect(q.items()).toHaveLength(0);
  });
  it('sets a refused waiting entry aside and continues with the rest', async () => {
    let online = false;
    const q = setup(async (key) => {
      if (!online) throw new RetryableError('offline');
      if (key === 'bad-key1') throw new ApiError(400, 'archived');
    });
    await Promise.all([q.queue.submit(payload, 'bad-key1', 'x'), q.queue.submit(payload, 'good-key', 'y')]);
    online = true;
    await q.queue.flush();
    expect(q.items()).toEqual([expect.objectContaining({ key: 'bad-key1', error: 'archived' })]);
  });
});

describe('secure storage', () => {
  it('round-trips long values in chunks and leaves no old chunks', async () => {
    const data = new Map<string, string>();
    const store = createSecureJson({
      getItemAsync: async (k) => data.get(k) ?? null,
      setItemAsync: async (k, v) => { expect(v.length).toBeLessThanOrEqual(600); data.set(k, v); },
      deleteItemAsync: async (k) => { data.delete(k); },
    });
    const long = { text: 'اردو '.repeat(500) };
    await store.set('queue', long);
    expect(await store.get('queue')).toEqual(long);
    await store.set('queue', []);
    expect([...data.keys()].sort()).toEqual(['queue.2.0', 'queue.meta']);
    await store.remove('queue');
    expect(data.size).toBe(0);
  });
});

describe('transaction form', () => {
  it('builds a transfer with a fee and strips thousands separators', () => {
    const values = emptyForm('2026-12-29', { type: 'TRANSFER', amount: '1,500', accountId: A, toAccountId: B, fee: '25' });
    expect(formSchema.safeParse(values).success).toBe(true);
    expect(buildPayload(values, 'Transfer', C)).toMatchObject({ amount: '1500', fee: '25', feeCategoryId: C, occurredOn: '2026-12-29' });
    expect(() => buildPayload(values, 'Transfer')).toThrow('category for fees');
  });
  it('reports what is missing', () => {
    const result = formSchema.safeParse(emptyForm('2026-02-30', { amount: '0' }));
    expect(result.error?.issues.map((i) => i.path[0]).sort()).toEqual(['accountId', 'amount', 'categoryId', 'occurredOn']);
  });
});

describe('entry display', () => {
  const line = (accountName: string, accountType: Entry['lines'][number]['accountType'], side: 'DEBIT' | 'CREDIT', amount: string) =>
    ({ accountId: accountName, accountName, accountType, side, amount });
  const view = (lines: Entry['lines']) => describeEntry({ lines } as Entry);

  it('reads income, expense and transfers with fees', () => {
    expect(view([line('UBL', 'ASSET', 'DEBIT', '9.00'), line('Salary', 'INCOME', 'CREDIT', '9.00')]).direction).toBe('in');
    expect(view([line('Food', 'EXPENSE', 'DEBIT', '2.00'), line('UBL', 'ASSET', 'CREDIT', '2.00')]).direction).toBe('out');
    expect(view([
      line('EasyPaisa', 'ASSET', 'DEBIT', '100.00'), line('UBL', 'ASSET', 'CREDIT', '100.00'),
      line('Bank charges', 'EXPENSE', 'DEBIT', '5.00'), line('UBL', 'ASSET', 'CREDIT', '5.00'),
    ])).toEqual({ amount: '100.00', direction: 'move', route: 'UBL → EasyPaisa' });
  });
});

describe('reconciliation help', () => {
  const result = (over: Partial<Reconciliation>): Reconciliation => ({
    id: 'r', accountId: A, accountName: 'UBL', asOf: '2026-12-31', statementBalance: '850.00', ledgerBalance: '900.00',
    difference: '-50.00', status: 'MISMATCHED', changedSince: false, ...over,
  });

  it('prefills an adjustment in the right direction without posting it', () => {
    expect(adjustmentParams(result({}))).toMatchObject({ direction: 'DECREASE', amount: '50.00', occurredOn: '2026-12-31' });
    expect(adjustmentParams(result({ difference: '7.25' }))).toMatchObject({ direction: 'INCREASE', amount: '7.25' });
  });
  it('accepts statement balances with separators or an overdraft', () => {
    expect(parseStatement('12,500.50')).toBe('12500.50');
    expect(parseStatement('-25')).toBe('-25');
    for (const bad of ['', '-', '1.234', 'abc']) expect(parseStatement(bad)).toBeNull();
  });
  it('explains the difference for assets and debts', () => {
    expect(explain(result({}), 'ASSET')).toContain('Rs 50 less');
    expect(explain(result({ difference: '50.00' }), 'LIABILITY')).toContain('owe Rs 50 more');
  });
  it('searches from the day after the last match', () => {
    const current = result({});
    const history = [current, result({ asOf: '2026-11-30', status: 'MATCHED' })];
    expect(searchFrom(history, current)).toBe('2026-12-01');
    expect(searchFrom([current], current)).toBeUndefined();
  });
});

describe('planning forms', () => {
  const fields: FieldSpec[] = [
    { name: 'amount', label: 'Amount', kind: 'money' },
    { name: 'note', label: 'Note', kind: 'text', optional: true },
    { name: 'isSalary', label: 'Salary', kind: 'switch' },
  ];

  it('builds a clean request and reports what is missing', () => {
    expect(buildBody(fields, { amount: ' 1,500 ', note: '', isSalary: 'yes' })).toEqual({ body: { amount: '1500', isSalary: true } });
    expect(buildBody(fields, {})).toEqual({ missing: 'Amount is required' });
  });
  it('reuses the key only for an identical retry', () => {
    let n = 0;
    const make = () => `key-${++n}`;
    const first = keyFor(null, { amount: '1' }, make);
    expect(keyFor(first, { amount: '1' }, make).key).toBe('key-1');
    expect(keyFor(first, { amount: '2' }, make).key).toBe('key-2');
  });
});

describe('statement import helpers', () => {
  const mapping = { headerRow: 0, date: 0, description: [1], amount: 2, dateOrder: 'DMY' as const, invertSign: false };

  it('keeps exactly one way of reading amounts', () => {
    const two = withAmountMode(mapping, 'two');
    expect([two.amount, two.debit, two.credit]).toEqual([undefined, 2, 3]);
    expect(withAmountMode(two, 'one')).toMatchObject({ amount: 2 });
    expect(withAmountMode(two, 'one').debit).toBeUndefined();
    expect(columnOptions(mapping, [['Date', '']]).map((c) => c.label)).toEqual(['Date', 'Column 2']);
  });
  it('saves in steps until done, and stops when nothing moves', async () => {
    const steps = [{ posted: 20, linked: 0, failed: [], remaining: 5 }, { posted: 3, linked: 1, failed: [{ line: 9, reason: 'x' }], remaining: 0 }];
    const seen: number[] = [];
    await expect(saveAll(async () => steps.shift()!, (done) => seen.push(done))).resolves.toMatchObject({ done: 24, remaining: 0 });
    expect(seen).toEqual([20, 24]);
    let calls = 0;
    await saveAll(async () => { calls++; return { posted: 0, linked: 0, failed: [], remaining: 7 }; }, () => {});
    expect(calls).toBe(1);
  });
});

describe('automation helpers', () => {
  it('schedules only upcoming reminders, without amounts', () => {
    const now = new Date('2027-01-01T06:00:00Z');
    const list = computeReminders([
      { label: 'Rent', dueOn: '2027-01-01' }, { label: 'Net', dueOn: '2027-01-05' }, { label: 'Far', dueOn: '2027-06-01' },
    ], now);
    expect(list.map((r) => [r.body, r.date.toISOString()])).toEqual([['Net', '2027-01-05T04:00:00.000Z']]);
  });
  it('groups captured messages and attaches the chosen account', () => {
    const messages = Array.from({ length: 51 }, (_, i) => ({ id: `${i}`, app: 'bank', title: 't', text: 'x'.repeat(2000), postedAt: '2027-01-01T00:00:00.000Z' }));
    const batches = toBatches(messages, { bank: 'acc' });
    expect(batches.map((b) => b.length)).toEqual([50, 1]);
    expect(batches[0][0].body).toMatchObject({ accountId: 'acc' });
    expect(batches[0][0].body.text).toHaveLength(1000);
  });
});
