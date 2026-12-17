/** A run reports what it spent, and an agent's folded run on an item says it (VAN-3065, VAN-5017). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { put, release } from './write.ts';
import { claim } from './work.ts';
import { beat } from './liveness.ts';
import { floorRuns } from '../floor/read.ts';
import { agentCards } from '../floor/agents.ts';
import { reportSpend, restateSpend, runSpent, sharesOn, type SpendRow } from './spend.ts';
import { liveSpent } from './budget.ts';
import { personDays } from '../money/days.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const opus = (input: number, output: number, cacheRead = 0, cacheWrite = 0) => ({ model: 'claude-opus-5-5', input, output, cacheRead, cacheWrite });

const base = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  for (const [i, title] of ['Cache the prices', 'Read through the cache'].entries()) await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'me', delegate: true }, `p${i}`);
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const run: Principal = { ...me.principal, agent: { id: agent.id, label: `vantage on ${agent.host}` }, surface: 'mcp', run: 'run-a' };
  return { me, run, ws };
});

async function seeded() {
  const t = await base();
  const { me, run, ws } = t.made;
  return { t, me, ws, run };
}

describe('what a run spent', () => {
  test('each report is shared evenly among the items the run worked since the report before', () => {
    const rows: SpendRow[] = [
      { at: '2026-12-01T10:10:00.000Z', tokens: 1000, usd: 1, peak: 40_000 },
      { at: '2026-12-01T10:20:00.000Z', tokens: 3000, usd: 3, peak: 90_000 },
      { at: '2026-12-01T10:30:00.000Z', tokens: 3500, usd: 4, peak: 20_000 },
    ];
    const spans = [
      { item: 'a', first: '2026-12-01T10:05:00.000Z', last: '2026-12-01T10:15:00.000Z' },
      { item: 'b', first: '2026-12-01T10:12:00.000Z', last: '2026-12-01T10:18:00.000Z' },
    ];
    // The first report is a's alone; the second met both, so each takes half; the third met neither.
    expect(sharesOn('a', rows, spans, '2026-12-01T10:00:00.000Z')).toEqual([
      { at: '2026-12-01T10:10:00.000Z', spent: { usd: 1, tokens: 1000, peak: 40_000 } },
      { at: '2026-12-01T10:20:00.000Z', spent: { usd: 1, tokens: 1000, peak: 90_000 } },
    ]);
    expect(sharesOn('b', rows, spans, '2026-12-01T10:00:00.000Z').map((s) => s.spent.usd)).toEqual([1]);
  });

  test("a run's own person reports it; the hub prices it, and keeps only a report that adds to the one before", async () => {
    const { t, me, run } = await seeded();
    // A run the hub never saw is not kept.
    expect(await reportSpend(t.ctx, me.principal, 'run-a', { usage: [opus(10, 10)] })).toEqual({ kept: false });
    await beat(t.ctx, run, undefined);
    await claim(t.ctx, run, 'AUTH-1', undefined, 'c1');
    const res = await t.app.request('/api/v1/runs/run-a/spend', { method: 'POST', headers: { ...me.headers, 'content-type': 'application/json' }, body: JSON.stringify({ usage: [opus(1_000_000, 100_000, 0, 0)], peak: 120_000 }) });
    // $4 a million fresh input and $20 a million output.
    expect(await res.json()).toEqual({ kept: true, usd: 6 });
    expect(await reportSpend(t.ctx, me.principal, 'run-a', { usage: [opus(1_000_000, 100_000)] })).toEqual({ kept: false });
    expect(await runSpent(t.ctx.db, me.principal.orgId, 'run-a')).toEqual({ usd: 6, tokens: 1_100_000, peak: 120_000 });
    // The Agents page counts it: the run's spend, and its agent's month.
    expect((await floorRuns(t.ctx, me.principal)).find((r) => r.id === 'run-a')?.spend).toEqual({ amount: 6, currency: 'USD' });
    expect((await agentCards(t.ctx, me.principal)).find((a) => a.id === run.agent!.id)?.month).toEqual({ amount: 6, currency: 'USD' });
    // Another person's report on the run is not kept.
    const other = await t.bearer('reader');
    expect(await reportSpend(t.ctx, other.principal, 'run-a', { usage: [opus(2_000_000, 0)] })).toEqual({ kept: false });
    // A report names its tokens by kind, never words.
    const bad = await t.app.request('/api/v1/runs/run-a/spend', { method: 'POST', headers: { ...me.headers, 'content-type': 'application/json' }, body: JSON.stringify({ usage: [opus(1, 1)], text: 'what the session said' }) });
    expect(bad.status).toBe(400);
  });
  test("the Money room's days add up to the month's live spend, a run's report split by the day it came", async () => {
    const { t, me, run } = await seeded();
    await beat(t.ctx, run, undefined);
    // A run reports what it has spent so far: $6 before the window, $12 the next day, $18 the day after.
    for (const [n, at] of [[1, '2026-12-01T12:00:00.000Z'], [2, '2026-12-02T15:00:00.000Z'], [3, '2026-12-03T15:00:00.000Z']] as const) {
      expect(await reportSpend(t.ctx, me.principal, 'run-a', { usage: [opus(n * 1_000_000, n * 100_000)] })).toEqual({ kept: true, usd: n * 6 });
      await t.ctx.db.query('update run_spend set at = $2 where run = $1 and usd = $3', ['run-a', at, n * 6]);
    }
    const from = new Date('2026-12-02T06:00:00.000Z');
    const until = new Date('2026-12-04T06:00:00.000Z');
    const days = await personDays(t.ctx.db, me.principal.orgId, from, until, 'America/Chicago');
    expect(days.map((d) => [d.day, d.usd])).toEqual([['2026-12-02', 6], ['2026-12-03', 6]]);
    const live = await liveSpent(t.ctx.db, me.principal.orgId, { house: true }, from, until);
    expect(days.reduce((s, d) => s + d.usd, 0)).toBe(live.usd);
  });
  test("a run's own person restates what it spent, and every read of its spend follows; nobody else can", async () => {
    const { t, me, run } = await seeded();
    await beat(t.ctx, run, undefined);
    // Counted twice: $18 where the run spent $6.
    expect(await reportSpend(t.ctx, me.principal, 'run-a', { usage: [opus(3_000_000, 300_000)] })).toEqual({ kept: true, usd: 18 });
    const other = await t.bearer('reader');
    const reports = [{ at: '2026-12-02T15:00:00.000Z', usage: [opus(500_000, 50_000)] }, { at: '2026-12-03T15:00:00.000Z', usage: [opus(1_000_000, 100_000)] }, { at: '2999-01-01T00:00:00.000Z', usage: [opus(9_000_000, 0)] }];
    expect(await restateSpend(t.ctx, other.principal, 'run-a', { reports })).toEqual({ restated: false });
    expect(await restateSpend(t.ctx, me.principal, 'run-a', { reports, paid: 'subscription' })).toEqual({ restated: true, reports: 2, usd: 6 });
    expect((await runSpent(t.ctx.db, me.principal.orgId, 'run-a'))?.usd).toBe(6);
    const days = await personDays(t.ctx.db, me.principal.orgId, new Date('2026-12-01T06:00:00.000Z'), new Date('2026-12-04T06:00:00.000Z'), 'America/Chicago');
    // A subscription meters no token, so none of it is what a gateway counts.
    expect(days.map((d) => [d.day, d.usd, d.metered])).toEqual([['2026-12-02', 3, 0], ['2026-12-03', 3, 0]]);
  });
});
