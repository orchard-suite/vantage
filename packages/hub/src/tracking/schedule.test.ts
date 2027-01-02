/** A roadmap's schedule (VAN-3166): builders as lanes in the program's one order, the tray, free slots, and what waits on the reader. */
import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { listsFor } from './projects.ts';
import { beat } from './liveness.ts';
import { move, put } from './write.ts';
import { startItem } from './start.ts';
import { claim } from './work.ts';
import { link } from './link-write.ts';
import { planProgram, type PlanItem, type PlanRun } from './schedule-plan.ts';
import { builderCount, runOf, type ScheduleData, type Starting } from '@vantage/layout';

const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const ago = (m: number): string => new Date(NOW - m * 60_000).toISOString();

const item = (key: string, at: number, over: Partial<PlanItem> = {}): PlanItem => ({
  id: key.toLowerCase(),
  key,
  title: `Item ${key}`,
  url: `/w/shop/work/${key}`,
  state: 'todo',
  stateText: 'To do',
  class: 'not-started',
  at,
  waits: [],
  frees: 0,
  asked: false,
  resting: false,
  held: false,
  time: { likely: 60, late: 120, from: 'agent' },
  ...over,
});
const run = (id: string, over: Partial<PlanRun> = {}): PlanRun => ({ id, name: `builder ${id}`, live: true, heard: ago(1), waits: false, handout: [], ...over });
const program = { id: 'shop', name: 'Shop', open: 6, steer: true };

describe('the plan of one program', () => {
  test("a builder's lane runs what it was handed in the program's order, from the card it works now", () => {
    const items = [
      item('SW-1', 0, { title: 'Outcome' }),
      item('SW-2', 1, { parentId: 'sw-1', claimRun: 'r1', claimedAt: ago(20), class: 'in-progress' }),
      item('SW-3', 2, { parentId: 'sw-1', waits: ['SW-2'] }),
      item('SW-4', 3, { title: 'Another', time: { likely: 30, late: 45, from: 'clock' } }),
    ];
    const p = planProgram({ program, items, runs: [run('r1', { claimed: 'SW-2', handout: ['SW-1'], handoutName: 'The epic' })], groups: [], done: [], now: NOW });
    expect(p.lanes.map((l) => [l.kind, l.title, l.cards])).toEqual([['started', 'The epic', ['SW-2', 'SW-3']], ['free', 'Free slot', []]]);
    // Its card at work took 20 of its likely 60 minutes; the next starts when it likely ends.
    expect([p.cards['SW-2']!.start, p.cards['SW-2']!.end, p.cards['SW-3']!.start]).toEqual([0, 40, 40]);
    expect(p.lanes[0]!.likely).toBe(100);
    expect(p.cards['SW-2']!.live).toMatchObject({ quiet: 1, stuck: false });
    // SW-3 waits on SW-2, so the chain is critical; SW-4 stands alone.
    expect([p.cards['SW-2']!.critical, p.cards['SW-3']!.critical, p.cards['SW-4']!.critical]).toEqual([true, true, false]);
    // No builder carries SW-4: it waits in the tray, and starts when the one builder frees up.
    expect(p.tray).toEqual([{ title: 'Work under no epic', open: 1, likely: 30, atRest: 0, first: { key: 'SW-4', title: 'Another', rank: 4, url: '/w/shop/work/SW-4' }, frees: 0 }]);
    expect(p.cards['SW-4']!.start).toBe(100);
    expect(p.folded).toBe(false);
  });

  test('a builder quiet over half an hour and past its size looks stuck', () => {
    const items = [item('SW-1', 0, { claimRun: 'r1', claimedAt: ago(90), class: 'in-progress' })];
    const p = planProgram({ program, items, runs: [run('r1', { claimed: 'SW-1', heard: ago(45) })], groups: [], done: [], now: NOW });
    expect(p.cards['SW-1']!.live).toMatchObject({ quiet: 45, stuck: true });
  });

  test('a lane of started work runs its goals by rank, and at its limit one free slot stands held', () => {
    const items = [item('SW-1', 0, { claimRun: 'r1', claimedAt: ago(5), class: 'in-progress' }), item('SW-2', 1), item('SW-3', 2)];
    const groups = [{ id: 'o1', key: 'SW-3', title: 'Ship the shop', url: '/w/shop/work/SW-3', goals: ['SW-3', 'SW-1'] }];
    const runs = [run('r1', { claimed: 'SW-1' })];
    const done = [{ key: 'SW-9', title: 'Cart', url: '/w/shop/work/SW-9', release: 'v1.2.0', run: 'r0' }, { key: 'SW-8', title: 'Other', release: 'v1.1.0' }];
    const p = planProgram({ program: { ...program, cap: 1, why: 'one chain until SHOP-0011 lifts' }, items, runs, groups, done, now: NOW });
    // The claimed goal first, then the rest of the started goals by rank.
    expect(p.lanes.map((l) => [l.kind, l.key, l.cards, l.held])).toEqual([
      ['started', 'SW-3', ['SW-1', 'SW-3'], undefined],
      ['free', undefined, [], 'One chain until SHOP-0011 lifts.'],
    ]);
    // What a builder that finished shipped folds into the program's own list.
    expect(p.shipped).toEqual([{ key: 'SW-9', title: 'Cart', url: '/w/shop/work/SW-9', release: 'v1.2.0' }, { key: 'SW-8', title: 'Other', release: 'v1.1.0' }]);
  });

  test('a walk-in lane counts against the walk-in limit, never the cap', () => {
    const items = [item('SW-1', 0, { claimRun: 'r1', claimedAt: ago(5), class: 'in-progress' }), item('SW-2', 1)];
    const groups = [{ id: 'o1', key: 'SW-1', title: 'Item SW-1', url: '/w/shop/work/SW-1', goals: ['SW-1'], walkIn: true as const }];
    const p = planProgram({ program: { ...program, cap: 1, walkins: 1 }, items, runs: [run('r1', { claimed: 'SW-1' })], groups, done: [], now: NOW });
    expect(p.lanes.map((l) => [l.kind, l.key, l.held])).toEqual([['walk-in', 'SW-1', undefined], ['free', undefined, undefined]]);
    expect(p.walkins).toBe(1);
  });

  test('free slots count room to start work, never the builders that finished', () => {
    const items = [item('SW-1', 0, { claimRun: 'r1', claimedAt: ago(5), class: 'in-progress' }), item('SW-2', 1)];
    const done = ['a', 'b', 'c', 'd', 'e'].map((r, n) => ({ key: `SW-${10 + n}`, title: `Shipped ${n}`, run: r }));
    // A builder on handed-out work counts against the limit; a walk-in would not.
    const runs = [run('r1', { claimed: 'SW-1', handout: ['SW-1'] })];
    const free = (cap?: number): string[] => planProgram({ program: { ...program, ...(cap === undefined ? {} : { cap }) }, items, runs, groups: [], done, now: NOW }).lanes.filter((l) => l.kind === 'free').map((l) => l.id);
    // Five builders finished today; with no limit, one slot starts another builder.
    expect(free()).toEqual(['slot:0']);
    // A limit of three with one at work leaves two.
    expect(free(3)).toEqual(['slot:0', 'slot:1']);
  });

  test('a builder on its way holds a slot and a lane of its own', () => {
    const items = [item('SW-1', 0, { claimRun: 'r1', claimedAt: ago(5), class: 'in-progress' }), item('SW-2', 1), item('SW-3', 2)];
    const base = { program: { ...program, cap: 3 }, runs: [run('r1', { claimed: 'SW-1', handout: ['SW-1'] })], done: [], now: NOW };
    const before = planProgram({ ...base, items, groups: [] });
    const starting: Starting = { step: 'opening', on: 'laptop-1' };
    const groups = [{ id: 'o1', key: 'SW-2', title: 'Item SW-2', url: '/w/shop/work/SW-2', goals: ['SW-2'] }];
    const after = planProgram({ ...base, items: items.map((i) => (i.key === 'SW-2' ? { ...i, starting, startedIn: 'o1' } : i)), groups });
    const drawn = (p: typeof before): unknown => [p.lanes.map((l) => [l.id, l.kind, l.cards, l.starting?.on]), p.cards['SW-2']!.starting, p.cards['SW-2']!.lane, builderCount({ programs: [p] } as unknown as ScheduleData).working, p.folded];
    expect(drawn(after)).toEqual([[['run:r1', 'started', ['SW-1'], undefined], ['start:SW-2', 'started', ['SW-2'], 'laptop-1'], ['slot:0', 'free', [], undefined]], starting, 'start:SW-2', 2, false]);
  });

  test('a program with no builder folds, and its slots up to its cap stand free', () => {
    const p = planProgram({ program: { ...program, cap: 2 }, items: [item('SW-1', 0), item('SW-2', 1, { waits: ['SW-1'] })], runs: [], groups: [], done: [], now: NOW });
    expect(p.folded).toBe(true);
    expect(p.lanes.map((l) => [l.kind, l.held])).toEqual([['free', undefined], ['free', undefined]]);
    // With none at work, the order runs one after another.
    expect([p.cards['SW-1']!.start, p.cards['SW-2']!.start]).toEqual([0, 60]);
  });
});

const PLAN = `title: Shop roadmap
kind: { prefix: PLAN, name: Shop roadmap, base: roadmap-item, parts: [PLAN] }
views: []
`;

describe('the schedule a reader opens', () => {
  test("a space's schedule names its builder, its started goals, the tray, and what waits on the reader", async () => {
    const t = await bare();
    const ada = await t.bearer('ada');
    const p = ada.principal;
    const spaces = (await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[];
    const ws = spaces.find((w) => w.kind !== 'personal') ?? spaces[0]!;
    const own = spaces.find((w) => w.kind === 'personal')!;
    await listsFor(t.ctx, own.id);
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: PLAN }) })).status).toBe(201);
    await replaceScopes(t.ctx.db, p.orgId, 'hub', [{ id: 'shop', name: 'Shop', kind: 'program', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
    const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
    await beat(t.ctx, session, undefined);
    let n = 0;
    const plan = async (title: string, parent?: string, type?: string): Promise<string> => (await put(t.ctx, p, { kind: 'PLAN', title, owner: 'me', scope: 'shop', place: 'last', ...(parent ? { parent } : {}), ...(type ? { labels: { type } } : {}) }, `p${++n}`)).key;
    const cart = await plan('The cart');
    const a1 = await plan('Cart holds items', cart);
    const a2 = await plan('Cart totals', cart);
    const a0 = await plan('Cart page loads', cart);
    await move(t.ctx, p, a0, { to: 'reported', note: 'It loads.' }, 'm0');
    const search = await plan('Search');
    const b1 = await plan('Search by name', search);
    // Its start runs it as a plan, which is the lane that carries it.
    const runs = /as the plan (\S+)/.exec((await startItem(t.ctx, session, cart, true, 's1', 'Ship the cart')).line)![1]!;
    await claim(t.ctx, session, a1, undefined, 'c1');

    const res = await t.json(`/api/v1/schedule?space=${ws.slug}&mode=everything`, { headers: ada.headers });
    expect(res.status).toBe(200);
    const s = res.body as unknown as ScheduleData;
    const shop = s.programs.find((x) => x.id === 'shop')!;
    expect(shop.lanes.map((l) => [l.kind, l.key, l.cards])).toEqual([['started', runs, [a1, a2]], ['free', undefined, []]]);
    expect(shop.tray.map((l) => [l.key, l.first?.key])).toEqual([[search, b1]]);
    expect(shop.order).toEqual([a1, a2, b1]);
    // Each epic names what it shipped, with the day, and the started work that carries it (VAN-3180).
    expect(shop.streams.map((x) => [x.key, x.open, x.shipped, x.recent.map((r) => r.key), x.startedBy?.key])).toEqual([[cart, 2, 1, [a0], runs], [search, 1, 0, [], undefined]]);
    expect(Date.parse(shop.streams[0]!.recent[0]!.at)).toBeGreaterThan(0);
    expect(shop.cards[a1]!.live?.stuck).toBe(false);
    // Nothing measured yet: every size is drawn at 45 minutes.
    expect(shop.cards[a2]!.time).toEqual({ likely: 45, late: 90, from: 'none' });
    expect(s.times).toContain('drawn at 45 m');
    // The same answer for the kind alone.
    const kind = await t.json(`/api/v1/schedule?kind=PLAN`, { headers: ada.headers });
    expect((kind.body as unknown as ScheduleData).programs[0]!.lanes[0]!.cards).toEqual([a1, a2]);
    // An epic's run sheet reads the same plan, in the same run order (VAN-3181).
    const sheet = (await t.json(`/api/v1/schedule?item=${cart}`, { headers: ada.headers })).body as unknown as ScheduleData;
    expect(runOf(sheet.programs[0]!, cart).map((c) => c.key)).toEqual(runOf(shop, cart).map((c) => c.key));
    // It reads only the item, its parts, and what they wait on, and says of each part what the whole schedule says.
    const b2 = await plan('Search totals', search);
    await link(t.ctx, p, a2, { rel: 'waits-on', target: b1 }, 'w1');
    await link(t.ctx, p, b2, { rel: 'waits-on', target: a2 }, 'w2');
    const read = async (q: string) => ((await t.json(`/api/v1/schedule?${q}`, { headers: ada.headers })).body as unknown as ScheduleData).programs[0]!;
    const [whole, own1] = [await read(`space=${ws.slug}&mode=everything`), await read(`item=${cart}`)];
    const told = (x: ScheduleData['programs'][number]) => runOf(x, cart).map((c) => [c.key, c.title, c.stateText, c.waitsOn, c.frees, c.live?.stuck, c.time]);
    expect(told(own1)).toEqual(told(whole));
    // Only the whole schedule names the plans that hold an epic's work.
    const { plans: held, ...stream } = whole.streams.find((x) => x.key === cart)!;
    expect(held?.map((x) => x.key)).toEqual([runs]);
    expect(own1.streams.find((x) => x.key === cart)).toEqual(stream);
    expect(own1.cards[a2]!.waitsOn).toEqual([b1]);
    expect(own1.lanes.filter((l) => l.builder).map((l) => l.key)).toEqual([runs]);
    expect(Object.keys(own1.cards)).not.toContain(a0);
    // A part with a small step of its own reads as an epic does on its page.
    const pay = await plan('Pay at the cart', a2, 'task');
    const inner = (await t.json(`/api/v1/schedule?item=${a2}`, { headers: ada.headers })).body as unknown as ScheduleData;
    expect(inner.programs[0]!.streams.find((x) => x.key === a2)).toMatchObject({ open: 1, shipped: 0 });
    expect(runOf(inner.programs[0]!, a2).map((c) => c.key)).toEqual([pay]);
  });

  test('a space that serves two programs gives each only its own items and builders', async () => {
    const t = await bare();
    const ada = await t.bearer('ada');
    const p = ada.principal;
    const spaces = (await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[];
    const ws = spaces.find((w) => w.kind !== 'personal') ?? spaces[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: PLAN }) })).status).toBe(201);
    await replaceScopes(t.ctx.db, p.orgId, 'hub', [
      { id: 'shop', name: 'Shop', kind: 'program', steward: 'ada@example.com', facets: [], profile: {}, topics: {} },
      { id: 'payments', name: 'Payments', kind: 'program', steward: 'ada@example.com', facets: [], profile: {}, topics: {} },
    ]);
    const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
    await beat(t.ctx, session, undefined);
    const cart = (await put(t.ctx, p, { kind: 'PLAN', title: 'The cart', owner: 'me', scope: 'shop', place: 'last' }, 'q1')).key;
    const refund = (await put(t.ctx, p, { kind: 'PLAN', title: 'Refunds', owner: 'me', scope: 'payments', place: 'last' }, 'q2')).key;
    await claim(t.ctx, session, cart, undefined, 'c1');

    const s = (await t.json(`/api/v1/schedule?space=${ws.slug}&mode=everything`, { headers: ada.headers })).body as unknown as ScheduleData;
    const shop = s.programs.find((x) => x.id === 'shop')!;
    const payments = s.programs.find((x) => x.id === 'payments')!;
    expect(Object.keys(shop.cards)).toEqual([cart]);
    expect(Object.keys(payments.cards)).toEqual([refund]);
    expect(shop.lanes.filter((l) => l.builder?.live)).toHaveLength(1);
    expect(payments.lanes.filter((l) => l.builder?.live)).toHaveLength(0);
  });
});
