import { afterEach, describe, expect, test } from 'bun:test';
import { fakeFetch, pageModel, testApp, type TestApp } from '../testing.ts';
import { randomId } from '../crypto.ts';
import { monthStart, setTimeZone } from '../day.ts';
import { allowance, left, refusal, type Allowance } from './limits.ts';

const AI_ENV = { AI_BASE_URL: 'https://gateway.test/v1', AI_API_KEY: 'org-key', AI_MODEL: 'claude-test', AI_DAILY_USD: '5' };

const YAML = `title: Shop
nodes:
  - name: Orders API
    type: api
views:
  - id: context
    title: Context
    include: { nodes: [orders-api] }
`;

interface Spend {
  readonly user: string;
  readonly model?: string;
  readonly at: Date;
  /** US dollars. */
  readonly cost?: number;
  readonly input?: number;
  readonly output?: number;
  readonly cacheRead?: number;
  readonly state?: string;
  readonly kind?: 'revise' | 'generate';
}

/** Writes revision rows straight into the table, as if they had run. */
async function spent(t: TestApp, rows: readonly Spend[]): Promise<void> {
  for (const r of rows) {
    await t.ctx.db.query(
      "insert into revisions (id, org_id, requested_by, comment_ids, model, state, input_tokens, output_tokens, cache_read_tokens, created_at, kind, cost_usd) values ($1, 'default', $2, '{}', $3, $4, $5, $6, $7, $8, $9, $10)",
      [randomId(), r.user, r.model ?? 'claude-test', r.state ?? 'accepted', r.input ?? 0, r.output ?? 0, r.cacheRead ?? 0, r.at, r.kind ?? 'revise', r.cost ?? 0],
    );
  }
}

async function setup(): Promise<{ t: TestApp; admin: Awaited<ReturnType<TestApp['bearer']>>; author: Awaited<ReturnType<TestApp['bearer']>>; id: string; comment: string }> {
  const { fetch } = fakeFetch([{ match: '/models', json: { data: [{ id: 'claude-test' }] } }]);
  const t = await testApp({ env: AI_ENV, fetch });
  const admin = await t.bearer('boss', { admin: true });
  const author = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: author.headers })).body['workspaces'] as { slug: string }[])[0]!;
  const created = await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: author.headers, body: JSON.stringify({ yaml: YAML }) });
  const id = (created.body['document'] as { id: string }).id;
  const c = await t.json(`/api/v1/documents/${id}/comments`, { method: 'POST', headers: author.headers, body: JSON.stringify({ text: 'Say the runtime', view: 'context', targets: ['orders-api'] }) });
  return { t, admin, author, id, comment: c.body['id'] as string };
}

describe('usage over time', () => {
  test('a month splits by person, model, and kind, in tokens and in money; the trend covers 12 months, and the CSV has a line per person, model, and kind', async () => {
    const { t, admin, author } = await setup();
    await spent(t, [
      { user: author.principal.userId, at: new Date('2026-10-03T10:00:00Z'), input: 100, output: 10, cacheRead: 50, cost: 0.5 },
      { user: author.principal.userId, model: 'gpt-test', at: new Date('2026-10-20T10:00:00Z'), input: 40, output: 4, state: 'rejected', cost: 0.2 },
      { user: admin.principal.userId, at: new Date('2026-10-31T23:59:00Z'), input: 10, output: 1, cost: 0.05 },
      { user: author.principal.userId, at: new Date('2026-11-01T00:00:00Z'), input: 999, cost: 9 },
      { user: author.principal.userId, at: new Date('2026-08-15T00:00:00Z'), input: 7, cost: 0.07 },
      { user: author.principal.userId, at: new Date('2026-10-12T10:00:00Z'), input: 30, output: 3, state: 'ready', kind: 'generate', cost: 0.1 },
    ]);
    const r = await t.json('/api/v1/admin/ai-usage?month=2026-10', { headers: admin.headers });
    expect(r.body['month']).toBe('2026-10');
    expect(r.body['people']).toMatchObject([
      {
        name: 'author',
        revisions: 2,
        generations: 1,
        accepted: 1,
        input: 170,
        output: 17,
        cacheRead: 50,
        total: 237,
        cost: 0.8,
        models: [{ model: 'claude-test', kind: 'revise', total: 160, cost: 0.5 }, { model: 'gpt-test', kind: 'revise', total: 44, cost: 0.2 }, { model: 'claude-test', kind: 'generate', requests: 1, total: 33, cost: 0.1 }],
      },
      { name: 'boss', total: 11, cost: 0.05 },
    ]);
    const months = r.body['months'] as { month: string; tokens: number; cost: number; revisions: number; generations: number; turns: number; asks: number; people: number }[];
    expect(months.length).toBe(12);
    expect(months[0]!.month).toBe('2025-11');
    expect(months.at(-1)).toEqual({ month: '2026-10', tokens: 248, cost: 0.85, revisions: 3, generations: 1, turns: 0, asks: 0, people: 2 });
    expect(months.find((m) => m.month === '2026-08')).toMatchObject({ tokens: 7, cost: 0.07 });
    expect(months.find((m) => m.month === '2026-09')).toMatchObject({ tokens: 0, cost: 0 });

    const csv = await (await t.app.request('/api/v1/admin/ai-usage.csv?month=2026-10', { headers: admin.headers })).text();
    expect(csv.split('\n')).toEqual([
      'month,person,model,kind,requests,accepted,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,total_tokens,cost_usd',
      '2026-10,author,claude-test,revise,1,1,100,10,50,0,160,0.500000',
      '2026-10,author,gpt-test,revise,1,0,40,4,0,0,44,0.200000',
      '2026-10,author,claude-test,generate,1,0,30,3,0,0,33,0.100000',
      '2026-10,boss,claude-test,revise,1,1,10,1,0,0,11,0.050000',
      '',
    ]);
    expect((await t.json('/api/v1/admin/ai-usage?month=2026-13', { headers: admin.headers })).status).toBe(400);
    expect((await t.json('/api/v1/admin/ai-usage', { headers: author.headers })).status).toBe(403);
    await t.ctx.db.close();
  });

  test('the dearest use comes first, whatever its tokens', async () => {
    const { t, admin, author } = await setup();
    await spent(t, [
      { user: author.principal.userId, at: new Date('2026-10-03T10:00:00Z'), input: 9000, cost: 0.01 },
      { user: admin.principal.userId, at: new Date('2026-10-04T10:00:00Z'), input: 10, cost: 2 },
    ]);
    const r = await t.json('/api/v1/admin/ai-usage?month=2026-10', { headers: admin.headers });
    expect((r.body['people'] as { name: string }[]).map((p) => p.name)).toEqual(['boss', 'author']);
    await t.ctx.db.close();
  });
});

describe('limits', () => {
  test('are in US dollars: defaults come from the deployment until an admin sets them; a person may have their own or be blocked', async () => {
    const { t, admin, author, id, comment } = await setup();
    const ask = () => t.json(`/api/v1/documents/${id}/revisions`, { method: 'POST', headers: author.headers, body: JSON.stringify({ comments: [comment] }) });
    const allowance = async () => (await t.json(`/api/v1/documents/${id}/revise`, { headers: author.headers })).body['allowance'];
    const put = (body: unknown, headers = admin.headers) => t.json('/api/v1/admin/ai-limits', { method: 'PUT', headers, body: JSON.stringify(body) });
    const own = (user: string, body: unknown) => t.json(`/api/v1/admin/ai-limits/users/${user}`, { method: 'PUT', headers: admin.headers, body: JSON.stringify(body) });
    expect((await t.json('/api/v1/admin/ai-limits', { headers: admin.headers })).body).toEqual({ defaults: { dailyUsd: 5, monthlyUsd: null, orgMonthlyUsd: null }, people: [] });

    await spent(t, [{ user: author.principal.userId, at: new Date(), cost: 0.9 }, { user: admin.principal.userId, at: new Date(), cost: 3 }]);
    const set = await put({ dailyUsd: null, monthlyUsd: 1, orgMonthlyUsd: 10 });
    expect(set.body['defaults']).toEqual({ dailyUsd: null, monthlyUsd: 1, orgMonthlyUsd: 10 });
    expect(await allowance()).toEqual({ blocked: false, today: 0.9, daily: null, month: 0.9, monthly: 1, orgMonth: 3.9, orgMonthly: 10, timeZone: 'UTC', currency: 'USD' });

    // A month that is spent stops the person, and a limit of their own lifts it.
    await spent(t, [{ user: author.principal.userId, at: monthStart(new Date()), cost: 0.1 }]);
    expect(await ask()).toMatchObject({ status: 429, body: { error: "you have reached this month's limit for the model ($1.00); it resets on the first of the month (UTC)" } });
    const mine = await own(author.principal.userId, { monthlyUsd: 5 });
    expect(mine.body['people']).toEqual([{ userId: author.principal.userId, name: 'author', dailyUsd: undefined, monthlyUsd: 5, blocked: false }]);
    expect((await ask()).status).toBe(202);
    await t.ctx.db.query("update revisions set state = 'failed' where state = 'queued'");

    // The organization's month stops everyone.
    await spent(t, [{ user: admin.principal.userId, at: new Date(), cost: 6 }]);
    expect(await ask()).toMatchObject({ status: 429, body: { error: "the organization has reached this month's limit for the model ($10.00); it resets on the first of the month (UTC)" } });
    await put({ dailyUsd: null, monthlyUsd: 1, orgMonthlyUsd: null });

    await own(author.principal.userId, { monthlyUsd: 5, blocked: true });
    expect(await ask()).toMatchObject({ status: 403, body: { error: 'an admin turned the model off for you' } });
    expect((await t.json(`/api/v1/admin/ai-limits/users/${author.principal.userId}`, { method: 'DELETE', headers: admin.headers })).status).toBe(204);
    expect((await ask()).status).toBe(429);

    expect((await put({ dailyUsd: 0, monthlyUsd: null, orgMonthlyUsd: null })).status).toBe(400);
    // A limit is kept to the cent.
    expect((await put({ dailyUsd: 2.499, monthlyUsd: null, orgMonthlyUsd: null })).body['defaults']).toEqual({ dailyUsd: 2.5, monthlyUsd: null, orgMonthlyUsd: null });
    expect((await own('nobody', {})).status).toBe(404);
    expect((await put({ dailyUsd: null, monthlyUsd: null, orgMonthlyUsd: null }, author.headers)).status).toBe(403);
    const audit = await t.ctx.db.query<{ what: string }>("select what from audit where what like 'ai.limits%' order by at");
    expect(audit.map((a) => a.what)).toEqual(['ai.limits.set', 'ai.limits.user.set', 'ai.limits.set', 'ai.limits.user.set', 'ai.limits.user.clear', 'ai.limits.set']);
    await t.ctx.db.close();
  });

  test("a person reaches their own limit before they can use up the organization's: their monthly limit is set, and below it", async () => {
    const { t, admin, author } = await setup();
    const put = (body: unknown) => t.json('/api/v1/admin/ai-limits', { method: 'PUT', headers: admin.headers, body: JSON.stringify(body) });
    const own = (body: unknown) => t.json(`/api/v1/admin/ai-limits/users/${author.principal.userId}`, { method: 'PUT', headers: admin.headers, body: JSON.stringify(body) });
    const BELOW = "each person's monthly limit must be set, and below the organization's, so that a person reaches their own limit first";

    // With a limit for the organization, each person's default is required and smaller.
    expect(await put({ dailyUsd: null, monthlyUsd: null, orgMonthlyUsd: 100 })).toMatchObject({ status: 400, body: { error: 'invalid body', details: { issues: [`monthlyUsd: ${BELOW}`] } } });
    expect((await put({ dailyUsd: null, monthlyUsd: 100, orgMonthlyUsd: 100 })).status).toBe(400);
    expect((await put({ dailyUsd: null, monthlyUsd: 120, orgMonthlyUsd: 100 })).status).toBe(400);
    expect((await put({ dailyUsd: null, monthlyUsd: 20, orgMonthlyUsd: 100 })).status).toBe(200);

    // A person's own limit sits below it too.
    expect(await own({ monthlyUsd: 100 })).toMatchObject({ status: 400, body: { error: "a person's monthly limit must be below the organization's $100.00, so that they reach their own limit first" } });
    expect((await own({ monthlyUsd: 60 })).status).toBe(200);
    // Only the month is held to it: a daily limit may be anything.
    expect((await own({ dailyUsd: 500, monthlyUsd: 60 })).status).toBe(200);

    // The organization's limit does not come down to a person's own.
    expect(await put({ dailyUsd: null, monthlyUsd: 20, orgMonthlyUsd: 60 })).toMatchObject({
      status: 400,
      body: { error: "author has a monthly limit of their own at or above $60.00; lower it first, so that a person reaches their own limit before the organization's" },
    });
    expect((await put({ dailyUsd: null, monthlyUsd: 20, orgMonthlyUsd: 60.01 })).status).toBe(200);

    // The database holds the same line, whoever writes the row.
    await expect(t.ctx.db.query('update ai_limits set monthly_usd = 70')).rejects.toThrow(/ai_limits_person_below_org/);
    await expect(t.ctx.db.query('update ai_limits set monthly_usd = null')).rejects.toThrow(/ai_limits_person_below_org/);
    await t.ctx.db.close();
  });

  test('the money a person has left is the least any of their limits leaves', () => {
    const a: Allowance = { blocked: false, today: 0.9, daily: 5, month: 0.9, monthly: 1, orgMonth: 3.9, orgMonthly: 10, timeZone: 'UTC', currency: 'USD' };
    expect(left(a)).toBeCloseTo(0.1, 6);
    expect(left({ ...a, monthly: null })).toBeCloseTo(4.1, 6);
    expect(left({ ...a, orgMonth: 9.95 })).toBeCloseTo(0.05, 6);
    expect(left({ ...a, daily: null, monthly: null, orgMonthly: null })).toBe(Infinity);
    expect(left({ ...a, month: 3 })).toBe(0);
    expect(left({ ...a, blocked: true })).toBe(0);
  });

  test('the Revisions tab shows the month in money, the chart against the cap, the limit forms, and people to give limits to', async () => {
    const { t, admin, author } = await setup();
    await spent(t, [{ user: author.principal.userId, at: new Date(), input: 1200, cacheRead: 300, cost: 1.5 }]);
    await t.json('/api/v1/admin/ai-limits', { method: 'PUT', headers: admin.headers, body: JSON.stringify({ dailyUsd: 5, monthlyUsd: 10, orgMonthlyUsd: 20 }) });
    await t.json(`/api/v1/admin/ai-limits/users/${author.principal.userId}`, { method: 'PUT', headers: admin.headers, body: JSON.stringify({ dailyUsd: 2.5 }) });
    const use = (await pageModel(t, '/admin/revisions', admin.headers, 'admin-revisions')).view.use!;
    expect(use.bars).toHaveLength(12);
    expect(use.bars.at(-1)).toMatchObject({ current: true, pct: 7.5, title: expect.stringContaining('$1.50, 1.5k tokens') });
    expect(use.cap).toEqual({ pct: 100, label: 'Monthly limit $20.00' });
    expect(use.total).toBe("$1.50 this month of the organization's $20.00, for 1.5k tokens.");
    expect(use.limits).toEqual({ dailyUsd: 5, monthlyUsd: 10, orgMonthlyUsd: 20 });
    expect(use.rows[0]?.models).toEqual([{ model: 'claude-test', kind: 'revise', total: '$1.50' }]);
    expect(use.rows[0]?.pills).toEqual([{ text: '$1.50' }, { text: '1.5k tokens' }, { text: '300 cached' }, { text: 'Own limits', tone: 'info' }]);
    expect(use.rows[0]?.own).toEqual({ dailyUsd: 2.5, monthlyUsd: null, blocked: false });
    expect(use.others).toContainEqual({ id: admin.principal.userId, name: 'boss' });
    expect(use.csv).toStartWith('/api/v1/admin/ai-usage.csv?month=');
    const past = (await pageModel(t, '/admin/revisions?month=2024-02', admin.headers, 'admin-revisions')).view.use!;
    expect(past.none).toBe('No model use in February 2024.');
    // A person with limits of their own keeps a row in a month they used nothing.
    expect(past.rows.map((r) => r.what)).toEqual(['Nothing this month']);
    await t.ctx.db.close();
  });
});

describe('limit windows in the estate zone', () => {
  afterEach(() => setTimeZone('UTC'));

  test('a day resets at midnight in the estate zone, not at midnight UTC', async () => {
    const { t, author } = await setup();
    const me = author.principal.userId;
    // 2 PM and 6:30 PM on November 27 in Chicago; the second is already November 28 in UTC.
    await spent(t, [{ user: me, at: new Date('2026-11-27T20:00:00Z'), cost: 3 }, { user: me, at: new Date('2026-11-28T00:30:00Z'), cost: 2.5 }]);
    const evening = new Date('2026-11-28T01:00:00Z');
    expect((await allowance(t.ctx.db, t.ctx.config, 'default', me, evening)).today).toBe(2.5);
    setTimeZone('America/Chicago');
    const a = await allowance(t.ctx.db, t.ctx.config, 'default', me, evening);
    expect(a.today).toBe(5.5);
    expect(refusal(a)?.message).toBe("you have reached today's limit for the model ($5.00); it resets at midnight (America/Chicago)");
    // Midnight in Chicago is 06:00 UTC: the day starts again then.
    expect((await allowance(t.ctx.db, t.ctx.config, 'default', me, new Date('2026-11-28T06:00:00Z'))).today).toBe(0);
    await t.ctx.db.close();
  });

  test('a month starts on the first in the estate zone, and the spend page counts the same months', async () => {
    const { t, admin, author } = await setup();
    const me = author.principal.userId;
    // 9 PM on November 30 in Chicago is December 1 in UTC.
    await spent(t, [{ user: me, at: new Date('2026-11-15T12:00:00Z'), input: 100, cost: 1 }, { user: me, at: new Date('2026-12-01T03:00:00Z'), input: 40, cost: 0.4 }]);
    const late = new Date('2026-12-01T04:00:00Z');
    expect((await allowance(t.ctx.db, t.ctx.config, 'default', me, late)).month).toBe(0.4);
    setTimeZone('America/Chicago');
    expect((await allowance(t.ctx.db, t.ctx.config, 'default', me, late)).month).toBe(1.4);
    const r = await t.json('/api/v1/admin/ai-usage?month=2026-11', { headers: admin.headers });
    expect((r.body['people'] as { total: number; cost: number }[])[0]).toMatchObject({ total: 140, cost: 1.4 });
    expect((r.body['months'] as { month: string; tokens: number; cost: number }[]).at(-1)).toMatchObject({ month: '2026-11', tokens: 140, cost: 1.4 });
    await t.ctx.db.close();
  });
});
