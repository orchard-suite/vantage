/** Forecasts in the hub (VAN-3030): flow from the events, a range on each open item and milestone, a milestone at risk when its 85th percentile passes its date, the critical path at an address, the proposal diff before and after, and an item's own dates never written. */
import { roadmapOf } from '../tracking/roadmap-view.ts';
import { describe, expect, test } from 'bun:test';
import { itemPage, testApp } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { dayOf, dayText } from '../day.ts';
import { addDays } from '../tracking/due.ts';
import { findItem } from '../tracking/access.ts';
import { get } from '../tracking/read.ts';
import { hold, link, move, put } from '../tracking/write.ts';
import { itemPart } from '../text/items.ts';
import { outline } from '../text/outline.ts';
import { parseAddress } from '../text/address.ts';
import { forecastOf, keepForecast } from './plan.ts';

/** The forecast job, as the worker runs it after a change. */
const kept = (t: { ctx: { db: Parameters<typeof keepForecast>[0] } }, orgId: string) => keepForecast(t.ctx.db, orgId);

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop plan\nkind: { prefix: PLAN, name: Shop plan, base: roadmap-item }\nviews: []\n',
  'title: Shop milestones\nkind: { prefix: PLANM, name: Shop milestones, base: milestone }\nviews: []\n',
  'title: Shop proposals\nkind: { prefix: PROP, name: Shop proposals, base: proposal }\nviews: []\n',
];

const DAY = 86_400_000;

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'payments', name: 'Payments', kind: 'team', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'payments');
  await t.bearer('bob');
  await t.bearer('carol');
  const a = ada.principal;
  // Six items done over the last weeks, one every three days, each four days from its start to done.
  for (let i = 1; i <= 6; i++) {
    await put(t.ctx, a, { kind: 'SW', title: `Done work ${i}` }, `sw${i}`);
    await move(t.ctx, a, `SW-${i}`, { to: 'doing' }, `go${i}`);
    await hold(t.ctx, a, `SW-${i}`, undefined, `h${i}`);
    await move(t.ctx, a, `SW-${i}`, { to: 'done' }, `fin${i}`);
    const id = (await findItem(t.ctx, a, `SW-${i}`)).item.id;
    const done = Date.now() - i * 3 * DAY;
    await t.ctx.db.query("update item_events set at = $2 where item_id = $1 and type = 'moved' and data ->> 'to' = 'done'", [id, new Date(done)]);
    await t.ctx.db.query("update item_events set at = $2 where item_id = $1 and (type <> 'moved' or data ->> 'to' <> 'done')", [id, new Date(done - 4 * DAY)]);
  }
  return { t, a, ada, ws };
}

describe('forecasts in the hub', () => {
  test('flow is read from the events, per kind and owner, at the kind\'s #flow, over the days since work was first tracked', async () => {
    const { t, a } = await seeded();
    const text = await outline(t.ctx, a, parseAddress('SW#flow'));
    // The first event is 22 days old, so the window is 23 days, not 90 with most of them empty.
    expect(text).toContain('SW flow over the 23 days');
    expect(text).toContain('6 done; cycle 50% 4 days, 85% 4 days (from 6)');
    expect(text).toContain('by owner:\n  ada@example.com: 6 done');
  });

  test('a waits-on chain shifts the forecast; a milestone whose 85th percentile passes its date is at risk; the critical path and slack are read at an address; no date is written', async () => {
    const { t, a, ada, ws } = await seeded();
    const today = dayOf();
    await put(t.ctx, a, { kind: 'PLANM', title: 'Checkout ready', labels: { date: addDays(today, 6) } }, 'm1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Cache the prices', labels: { horizon: 'now', start: today, end: addDays(today, 3) } }, 'p1');
    // Each has its own owner, so no lane queues one behind another.
    await put(t.ctx, a, { kind: 'PLAN', title: 'Faster checkout', owner: 'bob@example.com', labels: { horizon: 'now', start: today, end: addDays(today, 6) } }, 'p2');
    await put(t.ctx, a, { kind: 'PLAN', title: 'A side task', owner: 'carol@example.com', labels: { horizon: 'now', start: today, end: addDays(today, 6) } }, 'p3');
    for (const k of ['PLAN-1', 'PLAN-2', 'PLAN-3']) await link(t.ctx, a, k, { rel: 'toward', target: 'PLANM-1' }, `t-${k}`);
    await kept(t, a.orgId);
    const lone = await itemPart(t.ctx, a, 'PLAN-2', 'forecast');
    expect(lone).toContain(`PLAN-2 forecast: 50% by ${addDays(today, 4)}`);
    await link(t.ctx, a, 'PLAN-2', { rel: 'waits-on', target: 'PLAN-1' }, 'w1');
    await kept(t, a.orgId);
    const [c] = await get(t.ctx, a, ['PLAN-2']);
    expect(c && 'card' in c && c.card.forecast).toBe(`50% by ${addDays(today, 8)}, 85% by ${addDays(today, 8)}; from 6 cycle times of all work; after PLAN-1`);
    expect(await itemPart(t.ctx, a, 'PLAN-2', 'forecast')).toContain('waits on: PLAN-1');
    // Every item ends on or before the milestone's date, so only the forecast puts it at risk.
    const [m] = await get(t.ctx, a, ['PLANM-1']);
    const card = m && 'card' in m ? m.card : undefined;
    expect(card?.milestone?.status).toBe('at risk');
    expect(card?.milestone?.atRisk).toEqual([]);
    expect(card?.forecast).toContain(`at risk, its 85th percentile passes ${addDays(today, 6)}`);
    const part = await itemPart(t.ctx, a, 'PLANM-1', 'forecast');
    expect(part).toContain(`critical path, first to last (finish on median durations, slack in days):\n  PLAN-1  ${addDays(today, 4)}  slack 0\n  PLAN-2  ${addDays(today, 8)}  slack 0`);
    expect(part).toContain(`off the path:\n  PLAN-3  ${addDays(today, 4)}  slack 4`);
    expect(await outline(t.ctx, a, parseAddress('PLAN#critical-path'))).toContain('PLANM-1 Checkout ready forecast');
    // People see the range on the item's page and as a band on the roadmap's timeline, which ends at the milestone at risk.
    expect((await itemPage(t, `/w/${ws.slug}/work/PLAN-2`, ada.headers)).side.when?.tiles).toContainEqual({ label: 'Almost surely by', day: dayText(addDays(today, 8)) });
    const roadmap = await roadmapOf(t.ctx, a, 'PLAN');
    expect(roadmap.items.find((i) => i.key === 'PLAN-2')?.forecast).toEqual({ p50: addDays(today, 8), p85: addDays(today, 8) });
    expect(roadmap.milestone).toMatchObject({ key: 'PLANM-1', atRisk: true, path: ['PLAN-1', 'PLAN-2'] });
    // A later date puts it back on track, and nothing wrote the items' own dates.
    await put(t.ctx, a, { item: 'PLANM-1', labels: { date: addDays(today, 40) } }, 'm2');
    // A milestone's own date counts at once, before the job keeps the next forecast.
    const [later] = await get(t.ctx, a, ['PLANM-1']);
    expect(later && 'card' in later && later.card.milestone?.status).toBe('on track');
    expect((await findItem(t.ctx, a, 'PLAN-2')).item.labels).toEqual({ horizon: 'now', start: today, end: addDays(today, 6) });
  });

  test('a forecast is kept at the feed position; after an event a read serves the kept one and asks the worker once', async () => {
    const { t, a } = await seeded();
    await put(t.ctx, a, { kind: 'SW', title: 'Open work' }, 'o1');
    const first = await forecastOf(t.ctx.db, a.orgId);
    expect(await forecastOf(t.ctx.db, a.orgId)).toBe(first);
    const stored = await t.ctx.db.query<{ position: string }>('select position from forecasts where org_id = $1', [a.orgId]);
    expect(stored.length).toBe(1);
    await put(t.ctx, a, { kind: 'SW', title: 'More work' }, 'o2');
    const jobs = () => t.ctx.db.query<{ n: number }>("select count(*)::int as n from jobs where kind = 'forecast' and org_id = $1 and state = 'queued'", [a.orgId]);
    const queued = (await jobs())[0]!.n;
    // A request never computes it: it serves the kept forecast and queues the job, once.
    expect(Object.values((await forecastOf(t.ctx.db, a.orgId)).items).map((f) => f.key)).toEqual(['SW-7']);
    await forecastOf(t.ctx.db, a.orgId);
    expect((await jobs())[0]!.n).toBe(queued + 1);
    await kept(t, a.orgId);
    const second = await forecastOf(t.ctx.db, a.orgId);
    expect(Object.values(second.items).map((f) => f.key).sort()).toEqual(['SW-7', 'SW-8']);
  });

  test('a forecast another release made is computed again', async () => {
    const { t, a } = await seeded();
    await put(t.ctx, a, { kind: 'SW', title: 'Open work' }, 'o1');
    const now = new Date();
    await forecastOf(t.ctx.db, a.orgId, now, '1.0.0');
    // The older release's answer, as it sits in the table: not what this code would say.
    await t.ctx.db.query(`update forecasts set body = jsonb_set(body, '{trials}', '7'::jsonb) where org_id = $1`, [a.orgId]);
    const read = await forecastOf(t.ctx.db, a.orgId, now, '2.0.0');
    expect(read.trials).not.toBe(7);
    const stored = await t.ctx.db.query<{ version: string; trials: number }>(`select version, (body ->> 'trials')::int as trials from forecasts where org_id = $1`, [a.orgId]);
    expect(stored[0]).toEqual({ version: '2.0.0', trials: read.trials });
  });

  test('a proposal shows the forecast before and after its changes', async () => {
    const { t, a } = await seeded();
    const today = dayOf();
    await put(t.ctx, a, { kind: 'PLANM', title: 'Checkout ready', labels: { date: addDays(today, 6) } }, 'm1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Cache the prices', labels: { horizon: 'now' } }, 'p1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Faster checkout', owner: 'bob@example.com', labels: { horizon: 'now' } }, 'p2');
    for (const k of ['PLAN-1', 'PLAN-2']) await link(t.ctx, a, k, { rel: 'toward', target: 'PLANM-1' }, `t-${k}`);
    await link(t.ctx, a, 'PLAN-2', { rel: 'waits-on', target: 'PLAN-1' }, 'w1');
    const body = 'Run the two in parallel.\n\n```proposal\nreason: The cache does not block the checkout.\nchanges:\n  - { id: c1, do: link, item: PLAN-2, rel: waits-on, target: PLAN-1, remove: true }\n```\n';
    await put(t.ctx, a, { kind: 'PROP', title: 'Unblock the checkout', body }, 'pr1');
    const diff = await itemPart(t.ctx, a, 'PROP-1', 'diff');
    expect(diff).toContain('forecast before and after:');
    expect(diff).toContain(`PLANM-1: 50% by ${addDays(today, 8)}, 85% by ${addDays(today, 8)} → 50% by ${addDays(today, 4)}, 85% by ${addDays(today, 4)}, no longer at risk`);
    expect(diff).toContain(`PLAN-2: 50% by ${addDays(today, 8)}, 85% by ${addDays(today, 8)} → 50% by ${addDays(today, 4)}`);
  });
});
