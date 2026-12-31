/** Forecasts in the hub (VAN-3030): flow from the events, a range on each open item and milestone, a milestone at risk when its 85th percentile passes its date, the critical path at an address, the proposal diff before and after, and an item's own dates never written. */
import { roadmapOf } from '../tracking/roadmap-view.ts';
import { describe, expect, test } from 'bun:test';
import { itemPage, world } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { dayOf, dayText, nearDay } from '../day.ts';
import { addDays } from '../tracking/due.ts';
import { findItem } from '../tracking/access.ts';
import { find, get } from '../tracking/read.ts';
import { hold, link, move, put } from '../tracking/write.ts';
import { commitItem, itemPart, itemThing } from '../text/items.ts';
import { finish } from '../tracking/work.ts';
import { followMoved } from '../scopes/moved.ts';
import { outline } from '../text/outline.ts';
import { parseAddress } from '../text/address.ts';
import { forecastOf, keepForecast } from './plan.ts';
import { agingWork } from '../insights/aging.ts';

/** The forecast job, as the worker runs it after a change. */
const kept = (t: { ctx: { db: Parameters<typeof keepForecast>[0] } }, orgId: string) => keepForecast(t.ctx.db, orgId);

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item, parts: [SW] }\nviews: []\n',
  // No start limit, so plan items form no line and each owner's lane is its own: these tests weigh waits, not lines.
  'title: Shop plan\nkind: { prefix: PLAN, name: Shop plan, base: roadmap-item, start_limit: 0 }\nviews: []\n',
  'title: Shop milestones\nkind: { prefix: PLANM, name: Shop milestones, base: milestone }\nviews: []\n',
  'title: Shop proposals\nkind: { prefix: PROP, name: Shop proposals, base: proposal }\nviews: []\n',
];

const DAY = 86_400_000;

const flowing = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await t.bearer('bob');
  await t.bearer('carol');
  const a = ada.principal;
  // Six items done over the last weeks, one every three days, each four days from its start to done.
  for (let i = 1; i <= 6; i++) {
    await put(t.ctx, a, { kind: 'SW', title: `Done work ${i}` }, `sw${i}`);
    await move(t.ctx, a, `ADA-${i}`, { to: 'doing' }, `go${i}`);
    await hold(t.ctx, a, `ADA-${i}`, undefined, `h${i}`);
    await move(t.ctx, a, `ADA-${i}`, { to: 'done' }, `fin${i}`);
    const id = (await findItem(t.ctx, a, `ADA-${i}`)).item.id;
    const done = Date.now() - i * 3 * DAY;
    await t.ctx.db.query("update item_events set at = $2 where item_id = $1 and type = 'moved' and data ->> 'to' = 'done'", [id, new Date(done)]);
    await t.ctx.db.query("update item_events set at = $2 where item_id = $1 and (type <> 'moved' or data ->> 'to' <> 'done')", [id, new Date(done - 4 * DAY)]);
  }
  return { ada, ws, wsId };
});

async function seeded() {
  const t = await flowing();
  const { ada, ws } = t.made;
  return { t, a: ada.principal, ada, ws };
}

describe('forecasts in the hub', () => {
  test('flow is read from the events, per kind and owner, at the kind\'s #flow, over the days since work was first tracked', async () => {
    const { t, a } = await seeded();
    const text = await outline(t.ctx, a, parseAddress('SW#flow'));
    // The first event is 22 days old, so the window is 23 days, not 90 with most of them empty.
    expect(text).toContain('ada/shop-work flow over the 23 days');
    expect(text).toContain('6 done; cycle 50% 4 days, 85% 4 days (from 6)');
    expect(text).toContain('by owner:\n  ada@example.com: 6 done');
  });

  test('a waits-on chain shifts the forecast; a milestone whose 85th percentile passes its date is at risk; the critical path and slack are read at an address; no date is written', async () => {
    const { t, a, ada, ws } = await seeded();
    const today = dayOf();
    await put(t.ctx, a, { kind: 'PLANM', title: 'Checkout ready', labels: { date: addDays(today, 6) } }, 'm1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Cache the prices', labels: { start: today, end: addDays(today, 3) } }, 'p1');
    // Each has its own owner, so no lane queues one behind another.
    await put(t.ctx, a, { kind: 'PLAN', title: 'Faster checkout', owner: 'bob@example.com', labels: { start: today, end: addDays(today, 6) } }, 'p2');
    await put(t.ctx, a, { kind: 'PLAN', title: 'A side task', owner: 'carol@example.com', labels: { start: today, end: addDays(today, 6) } }, 'p3');
    for (const k of ['ADA-8', 'ADA-9', 'ADA-10']) await link(t.ctx, a, k, { rel: 'toward', target: 'ADA-7' }, `t-${k}`);
    await kept(t, a.orgId);
    const lone = await itemPart(t.ctx, a, 'ADA-9', 'forecast');
    expect(lone).toContain(`ADA-9 forecast: 50% by ${addDays(today, 4)}`);
    await link(t.ctx, a, 'ADA-9', { rel: 'waits-on', target: 'ADA-8' }, 'w1');
    await kept(t, a.orgId);
    const [c] = await get(t.ctx, a, ['ADA-9']);
    expect(c && 'card' in c && c.card.forecast).toBe(`50% by ${addDays(today, 8)}, 85% by ${addDays(today, 8)}; from 6 cycle times of all work; as if its line were handed out today; after ADA-8`);
    expect(await itemPart(t.ctx, a, 'ADA-9', 'forecast')).toContain('waits on: ADA-8');
    // Every item ends on or before the milestone's date, so only the forecast puts it at risk.
    const [m] = await get(t.ctx, a, ['ADA-7']);
    const card = m && 'card' in m ? m.card : undefined;
    expect(card?.milestone?.status).toBe('at risk');
    expect(card?.milestone?.atRisk).toEqual([]);
    expect(card?.forecast).toContain(`at risk, its 85th percentile passes ${addDays(today, 6)}`);
    const part = await itemPart(t.ctx, a, 'ADA-7', 'forecast');
    expect(part).toContain(`critical path, first to last (finish on median durations, slack in days):\n  ADA-8  ${addDays(today, 4)}  slack 0\n  ADA-9  ${addDays(today, 8)}  slack 0`);
    expect(part).toContain(`off the path:\n  ADA-10  ${addDays(today, 4)}  slack 4`);
    expect(await outline(t.ctx, a, parseAddress('PLAN#critical-path'))).toContain('ADA-7 Checkout ready forecast');
    // People see the range on the item's page and as a band on the roadmap's timeline, which ends at the milestone at risk.
    expect((await itemPage(t, `/w/${ws.slug}/work/ADA-9`, ada.headers)).forecast?.head).toBe(`Almost surely by ${dayText(addDays(today, 8))}`);
    const roadmap = await roadmapOf(t.ctx, a, 'PLAN');
    expect(roadmap.items.find((i) => i.key === 'ADA-9')?.forecast).toEqual({ p50: addDays(today, 8), p85: addDays(today, 8) });
    expect(roadmap.milestone).toMatchObject({ key: 'ADA-7', atRisk: true, path: ['ADA-8', 'ADA-9'] });
    // A change someone asked for reads the forecast of the work it became, in place of a resolve target (VAN-3155 point 16).
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Asks\nkind: { prefix: ASK, name: Asks, base: request }\nviews: []\n' }) })).status).toBe(201);
    const { key: asked } = await put(t.ctx, a, { kind: 'ASK', title: 'Pay in one press', labels: { type: 'change' } }, 'r1');
    await link(t.ctx, a, 'ADA-9', { rel: 'came-from', target: asked! }, 'r2');
    const [change] = await get(t.ctx, a, [asked!]);
    expect(change && 'card' in change && change.card.forecast).toBe(`the work it became is likely done ${nearDay(addDays(today, 8))}, and by ${nearDay(addDays(today, 8))} at the latest`);
    expect((await find(t.ctx, a, { kinds: ['ASK'] })).rows[0]!.queue).toMatchObject({ turn: 'team', likely: addDays(today, 8) });
    // A later date puts it back on track, and nothing wrote the items' own dates.
    await put(t.ctx, a, { item: 'ADA-7', labels: { date: addDays(today, 40) } }, 'm2');
    // A milestone's own date counts at once, before the job keeps the next forecast.
    const [later] = await get(t.ctx, a, ['ADA-7']);
    expect(later && 'card' in later && later.card.milestone?.status).toBe('on track');
    expect((await findItem(t.ctx, a, 'ADA-9')).item.labels).toEqual({ start: today, end: addDays(today, 6) });
  });

  test("a parent folds each part from its own team's pace, and says when a team has no history yet (VAN-3050)", async () => {
    const { t, a } = await seeded();
    const team = (id: string, name: string) => ({ id, name, kind: 'team', steward: 'ada@example.com', facets: [], profile: {}, topics: {} });
    await replaceScopes(t.ctx.db, a.orgId, 'hub', [team('payments', 'Payments'), team('orders', 'Orders')]);
    // The six finished items name no scope, so they are Payments' by their space's.
    await setWorkspaceScope(t.ctx.db, a.orgId, t.made.wsId, 'payments');
    await put(t.ctx, a, { kind: 'PLAN', title: 'New checkout' }, 'e');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Take the card', parent: 'ADA-7' }, 'e1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Ship the order', parent: 'ADA-7', scope: 'orders' }, 'e2');
    await kept(t, a.orgId);
    const parent = await itemPart(t.ctx, a, 'ADA-7', 'forecast');
    expect(parent).toContain('by team, each from its own pace:');
    expect(parent).toContain('Payments: 1 open part, from its 6 finished items');
    expect(parent).toContain("Orders: 1 open part, no history yet (no finished items), so from like work done elsewhere");
    expect(await itemPart(t.ctx, a, 'ADA-8', 'forecast')).toContain('from: 6 cycle times of Payments\nlane: Payments works 1 item at once');
    expect(await itemPart(t.ctx, a, 'ADA-9', 'forecast')).toContain('from: 6 cycle times of ada@example.com, since Orders has no history yet');
  });

  test("a parent holds a share per team against what each spent, and work that changes hands leaves its hours with the team that ran it (VAN-3050)", async () => {
    const { t, a, ada, ws } = await seeded();
    const team = (id: string, name: string) => ({ id, name, kind: 'team', steward: 'ada@example.com', facets: [], profile: {}, topics: {} });
    await replaceScopes(t.ctx.db, a.orgId, 'hub', [team('payments', 'Payments'), team('orders', 'Orders')]);
    await setWorkspaceScope(t.ctx.db, a.orgId, t.made.wsId, 'payments');
    const teamsOf = async () => (await itemPage(t, `/w/${ws.slug}/work/ADA-7`, ada.headers)).teams?.rows.map((r) => [r.scope, r.plan, r.used, r.over]);
    await put(t.ctx, a, { kind: 'PLAN', title: 'New checkout', shares: { payments: 40, orders: 60 } }, 'e');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Take the card', parent: 'ADA-7' }, 'e1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Ship the order', parent: 'ADA-7', scope: 'orders' }, 'e2');
    const ran = async (key: string, hours: number) => {
      await hold(t.ctx, a, key, undefined, `h-${key}`);
      await finish(t.ctx, a, key, { run: { summary: 'Built it.', proof: [], seconds: hours * 3600 } }, `r-${key}`);
    };
    await ran('ADA-8', 3);
    await ran('ADA-9', 1);
    // Payments' three hours stay its own once Orders takes the part over.
    await put(t.ctx, a, { item: 'ADA-8', scope: 'orders' }, 'over');
    expect(await teamsOf()).toEqual([['orders', '60% planned', '25% spent, 1 h', false], ['payments', '40% planned', '75% spent, 3 h', true]]);
    // The item's text holds the shares, takes a change to them, and a copy read before a run still writes.
    const text = (await itemThing(t.ctx, a, 'ADA-7')).text;
    expect(text).toContain('shares:\n  orders: 60\n  payments: 40\nspent:\n  - "Orders: 25%, 1 h, of a 60% share"');
    await commitItem(t.ctx, a, { create: false, key: 'ADA-7' }, text.replace('orders: 60', 'orders: 50'), undefined);
    expect((await findItem(t.ctx, a, 'ADA-7')).item.shares).toEqual({ orders: 50, payments: 40 });
    // More than the whole, a team that is not there, and an item no part goes under are refused.
    await expect(put(t.ctx, a, { item: 'ADA-7', shares: { payments: 70, orders: 60 } }, 'x1')).rejects.toThrow('add up to 130 percent');
    await expect(put(t.ctx, a, { item: 'ADA-7', shares: { returns: 10 } }, 'x2')).rejects.toThrow('no scope returns');
    await expect(put(t.ctx, a, { kind: 'PLANM', title: 'Checkout ready', shares: { orders: 10 } }, 'x3')).rejects.toThrow('has no parts');
    // A scope that moved in the catalog keeps its share under its new id.
    await followMoved(t.ctx.db, a.orgId, [{ id: 'fulfilment', formerly: ['orders'] }], new Set(['payments', 'fulfilment']));
    expect((await findItem(t.ctx, a, 'ADA-7')).item.shares).toEqual({ payments: 40, fulfilment: 50 });
  });

  test('a forecast is kept at the feed position; after an event a read serves the kept one and asks the worker once; another release computes it again', async () => {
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
    expect(Object.values((await forecastOf(t.ctx.db, a.orgId)).items).map((f) => f.key)).toEqual(['ADA-7']);
    await forecastOf(t.ctx.db, a.orgId);
    expect((await jobs())[0]!.n).toBe(queued + 1);
    await kept(t, a.orgId);
    const second = await forecastOf(t.ctx.db, a.orgId);
    expect(Object.values(second.items).map((f) => f.key).sort()).toEqual(['ADA-7', 'ADA-8']);
    // A forecast another release made is computed again.
    const now = new Date();
    await forecastOf(t.ctx.db, a.orgId, now, '1.0.0');
    // The older release's answer, as it sits in the table: not what this code would say.
    await t.ctx.db.query(`update forecasts set body = jsonb_set(body, '{trials}', '7'::jsonb) where org_id = $1`, [a.orgId]);
    const read = await forecastOf(t.ctx.db, a.orgId, now, '2.0.0');
    expect(read.trials).not.toBe(7);
    const again = await t.ctx.db.query<{ version: string; trials: number }>(`select version, (body ->> 'trials')::int as trials from forecasts where org_id = $1`, [a.orgId]);
    expect(again[0]).toEqual({ version: '2.0.0', trials: read.trials });
  });

  test('past forecasts are played again from what the events said then and judged once their line passes; the rate and why it misses stand beside each forecast, and work past its pace is aging', async () => {
    const { t, a } = await seeded();
    const db = t.ctx.db;
    await replaceScopes(db, a.orgId, 'hub', [{ id: 'payments', name: 'Payments', kind: 'team', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
    await setWorkspaceScope(db, a.orgId, t.made.wsId, 'payments');
    const ago = (days: number) => new Date(Date.now() - days * DAY);
    const idOf = async (key: string) => (await findItem(t.ctx, a, key)).item.id;
    const at = async (key: string, where: string, when: Date) => void (await db.query(`update item_events set at = $2 where item_id = $1 and ${where}`, [await idOf(key), when]));
    const began = (key: string, when: Date) => at(key, "type = 'moved' and data ->> 'class' = 'in-progress'", when);
    // Work with a part, begun ten days ago when finished work took four days; a second part joined two days later and is still open.
    for (const [i, title] of ['New checkout', 'The basket', 'Gift cards', 'Supplier prices', 'Show the prices', 'Print a receipt', 'Print a label'].entries()) await put(t.ctx, a, { kind: 'SW', title, ...(i === 3 || i === 6 ? { owner: 'bob@example.com' } : {}) }, `n${i}`);
    await link(t.ctx, a, 'ADA-8', { rel: 'part-of', target: 'ADA-7' }, 'l8');
    await link(t.ctx, a, 'ADA-9', { rel: 'part-of', target: 'ADA-7' }, 'l9');
    await link(t.ctx, a, 'ADA-11', { rel: 'waits-on', target: 'ADA-10' }, 'l11');
    for (const k of ['ADA-7', 'ADA-8', 'ADA-10', 'ADA-11', 'ADA-12', 'ADA-13']) await at(k, 'true', ago(12));
    await at('ADA-9', 'true', ago(8));
    for (const k of ['ADA-7', 'ADA-8']) {
      if ((await findItem(t.ctx, a, k)).item.class !== 'in-progress') await move(t.ctx, a, k, { to: 'doing' }, `g-${k}`);
      await began(k, ago(k === 'ADA-8' ? 10.1 : 10));
    }
    await move(t.ctx, a, 'ADA-8', { to: 'done' }, 'f8');
    await at('ADA-8', "type = 'moved' and data ->> 'to' = 'done'", ago(7));
    // Work begun twelve days ago on a wait that is still open.
    await move(t.ctx, a, 'ADA-11', { to: 'doing' }, 'g11');
    await began('ADA-11', ago(12));
    // Work begun nine days ago: one took on a wait since, and nothing explains the other.
    for (const k of ['ADA-12', 'ADA-13']) {
      await move(t.ctx, a, k, { to: 'doing' }, `g-${k}`);
      await began(k, ago(9));
    }
    await link(t.ctx, a, 'ADA-12', { rel: 'waits-on', target: 'ADA-9' }, 'l12');
    await db.query('update item_rows i set created_at = (select min(e.at) from item_events e where e.item_id = i.id)');
    await kept(t, a.orgId);
    const rows = await db.query<{ key: string; p85: string | null; waits: Record<string, string> }>('select i.key, r.p85, r.waits from forecast_replays r join items i on i.id = r.item_id');
    const line = (key: string) => rows.find((r) => r.key === key)?.p85;
    const day = (n: number) => dayOf(ago(n));
    // Each says what the hub would have said that day, whatever happened after: a part's four days, and four more behind a wait.
    expect(line('ADA-7')).toBe(addDays(day(10), 4));
    expect(line('ADA-12')).toBe(addDays(day(9), 4));
    expect(line('ADA-11')).toBe(addDays(day(12), 8));
    // The first work begun had nothing finished before it, so it had no forecast.
    expect(line('ADA-6')).toBeNull();
    // The job asks for itself again, since some it played had come due.
    expect(await db.query("select 1 from jobs where kind = 'forecast' and org_id = $1 and state = 'queued'", [a.orgId])).toHaveLength(1);
    await kept(t, a.orgId);
    // Three of the eight lines of single pieces did not hold: one had work added after, one waited on late work, one shows no cause.
    const why = 'In the last 90 days, forecasts like this held their 85 percent day 5 of 8 times. That is too rarely to lean on. Of the 3 that missed, 1 had work added after the forecast, and 1 waited on work that came late.';
    expect(await itemPart(t.ctx, a, 'ADA-10', 'forecast')).toContain(`how often it holds: ${why}`);
    // Work with parts misses at a rate of its own, so it never borrows this one.
    expect(await itemPart(t.ctx, a, 'ADA-7', 'forecast')).toContain('to say how often it holds (1 so far).');
    const [c] = await get(t.ctx, a, ['ADA-10']);
    expect(c && 'card' in c && c.card).toMatchObject({ forecast: expect.stringContaining('; such forecasts held 5 of 8 times, too rarely; from'), outlook: { holds: why } });
    // Seven pieces of finished work are too few to call any old; ten are enough, and work with parts is held against its own pace.
    expect(await agingWork(db, a.orgId)).toEqual([]);
    for (let i = 14; i <= 16; i++) {
      await put(t.ctx, a, { kind: 'SW', title: `Done work ${i}` }, `d${i}`);
      await move(t.ctx, a, `ADA-${i}`, { to: 'doing' }, `dg${i}`);
      await move(t.ctx, a, `ADA-${i}`, { to: 'done' }, `df${i}`);
      await at(`ADA-${i}`, 'true', ago(20));
      await at(`ADA-${i}`, "type = 'moved' and data ->> 'to' = 'done'", ago(16));
    }
    expect(await agingWork(db, a.orgId)).toMatchObject([{ scope: 'payments', parts: false, days: 4, items: [{ key: 'ADA-11', began: day(12), passed: addDays(day(12), 4) }, { key: 'ADA-12' }, { key: 'ADA-13' }] }]);
  });

  test('a proposal shows the forecast before and after its changes', async () => {
    const { t, a } = await seeded();
    const today = dayOf();
    await put(t.ctx, a, { kind: 'PLANM', title: 'Checkout ready', labels: { date: addDays(today, 6) } }, 'm1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Cache the prices' }, 'p1');
    await put(t.ctx, a, { kind: 'PLAN', title: 'Faster checkout', owner: 'bob@example.com' }, 'p2');
    for (const k of ['ADA-8', 'ADA-9']) await link(t.ctx, a, k, { rel: 'toward', target: 'ADA-7' }, `t-${k}`);
    await link(t.ctx, a, 'ADA-9', { rel: 'waits-on', target: 'ADA-8' }, 'w1');
    const body = 'Run the two in parallel.\n\n```proposal\nreason: The cache does not block the checkout.\nchanges:\n  - { id: c1, do: link, item: ADA-9, rel: waits-on, target: ADA-8, remove: true }\n```\n';
    await put(t.ctx, a, { kind: 'PROP', title: 'Unblock the checkout', body }, 'pr1');
    const diff = await itemPart(t.ctx, a, 'ADA-10', 'diff');
    expect(diff).toContain('forecast before and after:');
    expect(diff).toContain(`ADA-7: 50% by ${addDays(today, 8)}, 85% by ${addDays(today, 8)} → 50% by ${addDays(today, 4)}, 85% by ${addDays(today, 4)}, no longer at risk`);
    expect(diff).toContain(`ADA-9: 50% by ${addDays(today, 8)}, 85% by ${addDays(today, 8)} → 50% by ${addDays(today, 4)}`);
  });
});
