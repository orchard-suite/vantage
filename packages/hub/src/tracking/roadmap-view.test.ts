import { describe, expect, test } from 'bun:test';
import type { RoadmapData } from '@vantage/layout';
import { world } from '../testing.ts';
import { channelName } from '../db/db.ts';
import { createWorker } from '../worker/loop.ts';
import { kindNamed } from './kinds.ts';
import { KIND_CHANNEL_PREFIX } from './store.ts';
import { link, move, put } from './write.ts';
import { tellFeed } from './feed-teller.ts';
import { finish } from './work.ts';
import { queryRoadmap, roadmapOf } from './roadmap-view.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { kindOutline } from '../text/items.ts';
import { weeksOf } from '../steering/load-weeks.ts';
import { write } from '../text/change.ts';

/** A roadmap item's cost seen in use, as ORC-0072 asks of work filed from use. */
const SEEN = '## Seen in use\n\nA buyer waited on the prices.\n';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;
const PLAN = `title: Platform roadmap
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item, parts: [SW] }
`;

const base = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, PLAN]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  return { me, ws };
});

async function seeded() {
  const t = await base();
  const { me, ws } = t.made;
  return { t, me, p: me.principal, ws };
}

describe('a roadmap view reads its items for the reader (VAN-3036)', () => {
  test('a document that defines a kind draws its items as a roadmap of that kind, opening on its schedule', async () => {
    const { t, me, ws } = await seeded();
    await createWorker(t.ctx).drain();
    const bundle = await t.json(`/w/${ws.slug}/platform-roadmap/api/bundle`, { headers: me.headers });
    const listed = bundle.body['views'] as { id: string; digest: string }[];
    expect(listed.map((v) => v.id)).toEqual(['roadmap']);
    const entry = await t.json(`/w/${ws.slug}/platform-roadmap/api/bundle/view?view=roadmap&d=${listed[0]!.digest}`, { headers: me.headers });
    expect([entry.body['kind'], entry.body['roadmap']]).toEqual(['roadmap', { of: '.', look: 'schedule' }]);
    // The dot names the kind the document defines: the page carries its address, and its roadmap and schedule read there.
    const own = (bundle.body['hub'] as { own?: string } | undefined)?.own ?? '';
    expect(own).toBe(`${ws.slug}/platform-roadmap`);
    expect((await t.json(`/api/v1/kinds/${encodeURIComponent(own)}/roadmap`, { headers: me.headers })).status).toBe(200);
    expect((await t.json(`/api/v1/schedule?kind=${encodeURIComponent(own)}`, { headers: me.headers })).status).toBe(200);
  });

  test('the items come by their worked-out horizon in place order, with parts, waits, proof, and where their dates come from', async () => {
    const { t, me, p, ws } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'me', body: SEEN, labels: { start: '2026-03-01', end: '2026-03-20' } }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Checkout reads the cache', owner: 'me', body: SEEN }, 'r2');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Old search, done before the hub', owner: 'me', body: SEEN }, 'r3');
    await put(t.ctx, p, { kind: 'SW', title: 'Cache the price list', parent: 'AUTH-1' }, 'w1');
    await move(t.ctx, p, 'AUTH-4', { to: 'doing' }, 'm1');
    // Its part in a running plan makes the epic now (VAN-3211); the rest are in no plan, so later.
    const sprint = (await put(t.ctx, p, { kind: `${ws.slug}/plans`, title: 'Sprint 1' }, 'pl')).key;
    await put(t.ctx, p, { item: 'AUTH-4', plan: sprint }, 'pl-in');
    await move(t.ctx, p, sprint, { to: 'running' }, 'pl-run');
    await link(t.ctx, p, 'AUTH-2', { rel: 'waits-on', target: 'AUTH-1' }, 'l1');
    await move(t.ctx, p, 'AUTH-3', { to: 'reported', note: 'shipped in March', on: '2026-03-02' }, 'm2');
    const r = await t.json('/api/v1/kinds/PLAN/roadmap', { headers: me.headers });
    expect(r.status).toBe(200);
    const data = r.body as unknown as RoadmapData;
    expect(data.lanes.map((l) => l.id)).toEqual(['now', 'next', 'later']);
    // In a horizon, unplaced items read newest first.
    expect(data.items.map((i) => [i.key, i.lane])).toEqual([['AUTH-1', 'now'], ['AUTH-3', 'later'], ['AUTH-2', 'later']]);
    const cache = data.items.find((i) => i.key === 'AUTH-1')!;
    expect(cache).toMatchObject({ state: 'building', parts: { done: 0, total: 1 }, planned: { start: '2026-03-01', end: '2026-03-20' } });
    expect(cache.partList?.map((x) => [x.key, x.url])).toEqual([['AUTH-4', `/w/${ws.slug}/work/AUTH-4`]]);
    // Each epic names the plans that hold its work (VAN-3211); one in no plan names none.
    expect([cache.plans, data.items.find((i) => i.key === 'AUTH-2')!.plans]).toEqual([[{ key: sprint, title: 'Sprint 1', state: 'running' }], undefined]);
    expect(cache.began).toBeDefined();
    expect(cache.proofAt).toBeDefined();
    expect(data.items.find((i) => i.key === 'AUTH-2')!.waitsOn).toEqual(['AUTH-1']);
    expect(data.items.find((i) => i.key === 'AUTH-3')).toMatchObject({ ended: '2026-03-02', endedBy: 'attested' });
  });

  test('the feed tells the kind channel that its items moved, once for many events, and nothing more', async () => {
    const { t, p } = await seeded();
    const kind = (await kindNamed(t.ctx.db, p.orgId, 'PLAN'))!;
    const heard: string[] = [];
    const stop = await t.ctx.db.listen(channelName(KIND_CHANNEL_PREFIX, kind.id), (x) => heard.push(x));
    await tellFeed(t.ctx.db);
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'me', body: SEEN }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Search by size', owner: 'me', body: SEEN }, 'r2');
    await new Promise((r) => setTimeout(r, 50));
    // The write itself tells nobody (VAN-3120).
    expect(heard).toEqual([]);
    expect(await tellFeed(t.ctx.db)).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 50));
    await stop();
    expect(heard).toEqual(['{"items":true}']);
  });

  test("an owner that holds more hours in now than it stated is over: split, finished, unsized, and unplanned work adds none, and its team's work elsewhere counts", async () => {
    const { t, me, p, ws } = await seeded();
    const scope = (id: string, name: string, kind: string, parent?: string) => ({ id, name, kind, ...(parent ? { parent } : {}), steward: 'author@example.com', facets: [], topics: {}, profile: {} });
    await replaceScopes(t.ctx.db, p.orgId, 'hub', [scope('team:deck', 'Deck', 'team'), scope('checkout', 'Checkout', 'program', 'team:deck'), scope('billing', 'Billing', 'program')]);
    await t.ctx.db.query("insert into teams (id, org_id, slug, name) values ('tm-deck', $1, 'deck', 'Deck')", [p.orgId]);
    let n = 0;
    const work = async (into: string | undefined, given: Record<string, unknown>): Promise<string> => (await put(t.ctx, p, { kind: 'SW', title: `Work ${++n}`, ...(into ? { plan: into } : {}), ...given }, `w${n}`)).key;
    // Five finished runs of an hour and a half: what an L takes here.
    for (let i = 0; i < 5; i++) {
      const key = await work(undefined, { labels: { size: 'L' }, scope: 'billing', owner: 'me' });
      await move(t.ctx, p, key, { to: 'doing' }, `go${i}`);
      await finish(t.ctx, p, key, { move: 'done', run: { summary: 'Built it.', proof: [], seconds: 5400 } }, `f${i}`);
    }
    const sprint = await work(undefined, { kind: `${ws.slug}/plans`, title: 'Sprint 1' });
    const L = { labels: { size: 'L' } };
    const split = await work(undefined, { ...L, kind: 'PLAN', body: SEEN, scope: 'checkout' });
    await work(sprint, { ...L, scope: 'checkout', parent: split });
    await work(sprint, { ...L, scope: 'checkout' });
    await work(sprint, { scope: 'checkout' });
    await work(sprint, { labels: { size: 'S' }, scope: 'checkout' });
    await work(undefined, { ...L, scope: 'checkout' });
    // Built, and waiting only on its release.
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: 'title: Shop delivery\nkind: { prefix: DL, name: Shop delivery, base: delivery-gated }\nviews: []\n' }) })).status).toBe(201);
    const built = await work(sprint, { ...L, kind: 'DL', body: SEEN, scope: 'checkout' });
    await t.ctx.db.query("update item_rows set state = 'delivery', class = 'in-progress' where key = $1", [built]);
    // Deck's own team holds one in Billing.
    await work(sprint, { ...L, scope: 'billing', owner: 'team:deck' });
    await move(t.ctx, p, sprint, { to: 'running' }, 'run');
    expect((await roadmapOf(t.ctx, p, 'SW')).capacity).toBeUndefined();
    const saved = await write(t.ctx, p, [{ address: 'steering', text: 'scopes:\n  checkout: { hours: 2 }\n  team:deck: { hours: 4.5 }\n  billing: { hours: 40 }\n' }], undefined, { surface: 'mcp' });
    expect(saved[0]!.message).toStartWith('saved');
    const data = await roadmapOf(t.ctx, p, 'SW');
    expect(data.capacity?.map((o) => [o.scope, o.words])).toEqual([
      ['checkout', '3 of 2 hours a week, over by 1 h (1 not sized, 1 not measured yet)'],
      ['billing', '1½ of 40 hours a week'],
      ['team:deck', '4½ of 4½ hours a week (1 not sized, 1 not measured yet)'],
    ]);
    // An agent reads the same words; an epic is in now by its part, and adds no hours of its own.
    expect(await kindOutline(t.ctx, p, 'SW', 'now')).toContain('hours in now: Checkout (checkout) 3 of 2 hours a week, over by 1 h');
    expect((await roadmapOf(t.ctx, p, 'PLAN')).capacity?.map((o) => [o.scope, o.need])).toEqual([['checkout', 3], ['team:deck', 4.5]]);
    expect((await queryRoadmap(t.ctx, p, 'scope: checkout state: open')).capacity).toHaveLength(3);
  });

  test("lanes by team hold each item in the lane of the team that owns it, with that team's load by its items' forecasts against its stated hours; a past page and any other field lane the same way", async () => {
    const { t, me, p } = await seeded();
    const team = (id: string, name: string) => ({ id: `team:${id}`, name, kind: 'team', steward: 'author@example.com', facets: [], topics: {}, profile: {} });
    await replaceScopes(t.ctx.db, p.orgId, 'hub', [team('orders', 'Orders'), team('stock', 'Stock')]);
    let n = 0;
    const work = async (given: Record<string, unknown>): Promise<string> => (await put(t.ctx, p, { kind: 'SW', title: `Work ${++n}`, ...given }, `w${n}`)).key;
    const L = { labels: { size: 'L' } };
    for (let i = 0; i < 5; i++) {
      const key = await work({ ...L, scope: 'team:orders', owner: 'me' });
      await move(t.ctx, p, key, { to: 'doing' }, `go${i}`);
      await finish(t.ctx, p, key, { move: 'done', run: { summary: 'Built it.', proof: [], seconds: 5400 } }, `f${i}`);
    }
    const epic = await work({ kind: 'PLAN', body: SEEN });
    const orders = await work({ ...L, scope: 'team:orders', parent: epic });
    const stock = await work({ ...L, scope: 'team:stock', parent: epic });
    // Orders holds a second L that this timeline does not draw.
    await work({ ...L, scope: 'team:orders' });
    await link(t.ctx, p, stock, { rel: 'waits-on', target: orders }, 'l');
    await write(t.ctx, p, [{ address: 'steering', text: 'scopes:\n  team:orders: { hours: 2 }\n' }], undefined, { surface: 'mcp' });
    const read = async (q: string): Promise<RoadmapData> => (await t.json(`/api/v1/roadmap?${q}`, { headers: me.headers })).body as unknown as RoadmapData;
    const under = `query=${encodeURIComponent(`under: ${epic}`)}`;
    const data = await read(`${under}&lanes=scope`);
    expect([data.lanesBy?.id, data.lanes.map((l) => [l.id, l.text])]).toEqual(['scope', [['team:orders', 'Orders'], ['team:stock', 'Stock']]]);
    expect(data.items.filter((i) => i.key !== epic).map((i) => [i.key, i.lane]).toSorted()).toEqual([[orders, 'team:orders'], [stock, 'team:stock']]);
    // Two runs of an hour and a half in one week, one of them drawn here, against two hours; Stock states none.
    expect(data.load?.map((l) => [l.scope, l.hours, l.weeks.map((w) => [w.need, w.here, w.over])])).toEqual([['team:orders', 2, [[3, 1.5, true]]], ['team:stock', undefined, [[1.5, 1.5, false]]]]);
    const past = await read('query=kind:%20SW&past=newest&lanes=scope');
    expect([past.lanes.map((l) => l.id), past.items.length]).toEqual([['team:orders'], 5]);
    expect((await read(`${under}&lanes=size`)).lanes.map((l) => l.id)).toEqual(['L']);
    const refused = await t.json(`/api/v1/roadmap?${under}&lanes=color`, { headers: me.headers });
    expect([refused.status, JSON.stringify(refused.body)]).toEqual([400, expect.stringContaining('no field color')]);
  });

  test('a load spreads its hours over the days the forecast works them, and leaves out the days already gone', () => {
    const at = (need: number, start: string, p50: string, here = true) => ({ need, here, forecast: { start, p50 } });
    // Fourteen hours from Mar 2 to Mar 15 leave seven from Mar 9; ten more start in the second week.
    const weeks = weeksOf([at(14, '2026-03-02', '2026-03-16'), at(10, '2026-03-16', '2026-03-26', false)], '2026-03-09', 8);
    expect(weeks).toEqual([
      { from: '2026-03-09', need: 7, here: 7, over: false },
      { from: '2026-03-16', need: 7, here: 0, over: false },
      { from: '2026-03-23', need: 3, here: 0, over: false },
    ]);
  });
});
