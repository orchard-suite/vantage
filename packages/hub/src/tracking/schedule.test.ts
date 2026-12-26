/** A roadmap's schedule (VAN-3166): builders as lanes in the program's one order, the tray, free slots, and what waits on the reader. */
import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { listsFor } from './projects.ts';
import { beat } from './liveness.ts';
import { link, move, put } from './write.ts';
import { claim } from './work.ts';
import { planProgram, type PlanItem, type PlanRun } from './schedule-plan.ts';
import { builderCount, runOf, type ScheduleData, type Starting } from '@vantage/layout';
import type { OrchestratePage } from '../web/orchestrate-zoom.ts';
import { orchestrateWith } from '../../../app/src/lib/started.ts';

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
  test("a builder's lane runs its order in the program's order, from the card it works now", () => {
    const items = [
      item('SW-1', 0, { title: 'Outcome' }),
      item('SW-2', 1, { parentId: 'sw-1', claimRun: 'r1', claimedAt: ago(20), class: 'in-progress' }),
      item('SW-3', 2, { parentId: 'sw-1', waits: ['SW-2'] }),
      item('SW-4', 3, { title: 'Another', time: { likely: 30, late: 45, from: 'clock' } }),
    ];
    const p = planProgram({ program, items, runs: [run('r1', { claimed: 'SW-2', handout: ['SW-1'], handoutName: 'The epic' })], orders: [], done: [], now: NOW });
    expect(p.lanes.map((l) => [l.kind, l.title, l.cards])).toEqual([['order', 'The epic', ['SW-2', 'SW-3']], ['free', 'Free slot', []]]);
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
    const p = planProgram({ program, items, runs: [run('r1', { claimed: 'SW-1', heard: ago(45) })], orders: [], done: [], now: NOW });
    expect(p.cards['SW-1']!.live).toMatchObject({ quiet: 45, stuck: true });
  });

  test('an order lane runs the goals in the order, and at its limit one free slot stands held', () => {
    const items = [item('SW-1', 0, { claimRun: 'r1', claimedAt: ago(5), class: 'in-progress' }), item('SW-2', 1), item('SW-3', 2)];
    const orders = [{ id: 'o1', key: 'SO-1', title: 'Ship the shop', url: '/w/shop/work/SO-1', goals: ['SW-3', 'SW-1'] }];
    const runs = [run('r1', { claimed: 'SW-1' })];
    const done = [{ key: 'SW-9', title: 'Cart', url: '/w/shop/work/SW-9', release: 'v1.2.0', run: 'r0' }, { key: 'SW-8', title: 'Other', release: 'v1.1.0' }];
    const p = planProgram({ program: { ...program, cap: 1, why: 'one chain until SHOP-0011 lifts' }, items, runs, orders, done, now: NOW });
    // The claimed goal first, then the rest of the order's goals by rank.
    expect(p.lanes.map((l) => [l.kind, l.key, l.cards, l.held])).toEqual([
      ['order', 'SO-1', ['SW-1', 'SW-3'], undefined],
      ['free', undefined, [], 'One chain until SHOP-0011 lifts.'],
    ]);
    // What a builder that finished shipped folds into the program's own list.
    expect(p.shipped).toEqual([{ key: 'SW-9', title: 'Cart', url: '/w/shop/work/SW-9', release: 'v1.2.0' }, { key: 'SW-8', title: 'Other', release: 'v1.1.0' }]);
  });

  test('a walk-in lane counts against the walk-in limit, never the cap', () => {
    const items = [item('SW-1', 0, { claimRun: 'r1', claimedAt: ago(5), class: 'in-progress' }), item('SW-2', 1)];
    const orders = [{ id: 'o1', key: 'SO-1', title: 'Walk-in: Item SW-1', url: '/w/shop/work/SO-1', goals: ['SW-1'], walkIn: true as const }];
    const p = planProgram({ program: { ...program, cap: 1, walkins: 1 }, items, runs: [run('r1', { claimed: 'SW-1' })], orders, done: [], now: NOW });
    expect(p.lanes.map((l) => [l.kind, l.key, l.held])).toEqual([['walk-in', 'SO-1', undefined], ['free', undefined, undefined]]);
    expect(p.walkins).toBe(1);
  });

  test('free slots count room to start work, never the builders that finished', () => {
    const items = [item('SW-1', 0, { claimRun: 'r1', claimedAt: ago(5), class: 'in-progress' }), item('SW-2', 1)];
    const done = ['a', 'b', 'c', 'd', 'e'].map((r, n) => ({ key: `SW-${10 + n}`, title: `Shipped ${n}`, run: r }));
    // A builder on handed-out work counts against the limit; a walk-in would not.
    const runs = [run('r1', { claimed: 'SW-1', handout: ['SW-1'] })];
    const free = (cap?: number): string[] => planProgram({ program: { ...program, ...(cap === undefined ? {} : { cap }) }, items, runs, orders: [], done, now: NOW }).lanes.filter((l) => l.kind === 'free').map((l) => l.id);
    // Five builders finished today; with no limit, one slot starts another builder.
    expect(free()).toEqual(['slot:0']);
    // A limit of three with one at work leaves two.
    expect(free(3)).toEqual(['slot:0', 'slot:1']);
  });

  test('a builder on its way holds a slot and a lane of its own, and the page draws the press the same way before the hub answers', () => {
    const items = [item('SW-1', 0, { claimRun: 'r1', claimedAt: ago(5), class: 'in-progress' }), item('SW-2', 1), item('SW-3', 2)];
    const base = { program: { ...program, cap: 3 }, runs: [run('r1', { claimed: 'SW-1', handout: ['SW-1'] })], done: [], now: NOW };
    const before = planProgram({ ...base, items, orders: [] });
    const starting: Starting = { step: 'opening', on: 'laptop-1' };
    const orders = [{ id: 'o1', key: 'SO-1', title: 'Item SW-2', url: '/w/shop/work/SO-1', goals: ['SW-2'] }];
    const after = planProgram({ ...base, items: items.map((i) => (i.key === 'SW-2' ? { ...i, starting, startedIn: 'o1' } : i)), orders });
    const drawn = (p: typeof before): unknown => [p.lanes.map((l) => [l.id, l.kind, l.cards, l.starting?.on]), p.cards['SW-2']!.starting, p.cards['SW-2']!.lane, builderCount({ programs: [p] } as unknown as ScheduleData).working, p.folded];
    expect(drawn(after)).toEqual([[['run:r1', 'order', ['SW-1'], undefined], ['start:SW-2', 'order', ['SW-2'], 'laptop-1'], ['slot:0', 'free', [], undefined]], starting, 'start:SW-2', 2, false]);
    const page = { work: { rows: [{ key: 'SW-2', state: 'ready', freed: true }] }, board: { schedule: { programs: [before] } }, house: { at: 1, of: 3 } } as unknown as OrchestratePage;
    const board = orchestrateWith(page, { 'SW-2': starting });
    // The map's tile and the List's row take the press with the schedule, and the house counts the builder.
    expect([drawn(board.board!.schedule.programs[0]!), board.house.at, board.work.rows[0]!.state, board.work.rows[0]!.freed]).toEqual([drawn(after), 2, 'building', undefined]);
    // One in line opens no lane and takes no slot.
    const line: Starting = { step: 'line', why: 'builders', place: 1 };
    const held = orchestrateWith(page, { 'SW-2': line });
    const p = held.board!.schedule.programs[0]!;
    expect([p.lanes, held.house.at, p.cards['SW-2']!.starting, held.work.rows[0]!.state]).toEqual([before.lanes, 1, line, 'waiting']);
  });

  test('a program with no builder folds, and its slots up to its cap stand free', () => {
    const p = planProgram({ program: { ...program, cap: 2 }, items: [item('SW-1', 0), item('SW-2', 1, { waits: ['SW-1'] })], runs: [], orders: [], done: [], now: NOW });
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
  test("a space's schedule names its builder, its order's goals, the tray, and what waits on the reader", async () => {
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
    const plan = async (title: string, parent?: string): Promise<string> => (await put(t.ctx, p, { kind: 'PLAN', title, owner: 'me', scope: 'shop', place: 'last', ...(parent ? { parent } : {}) }, `p${++n}`)).key;
    const cart = await plan('The cart');
    const a1 = await plan('Cart holds items', cart);
    const a2 = await plan('Cart totals', cart);
    const a0 = await plan('Cart page loads', cart);
    await move(t.ctx, p, a0, { to: 'reported', note: 'It loads.' }, 'm0');
    const search = await plan('Search');
    const b1 = await plan('Search by name', search);
    const { key: order } = await put(t.ctx, session, { kind: `${own.slug}/orders`, title: 'Ship the cart' }, 'o1');
    for (const g of [a1, a2]) await link(t.ctx, session, order, { rel: 'waits-on', target: g }, `l-${g}`);
    await claim(t.ctx, session, a1, undefined, 'c1');

    const res = await t.json(`/api/v1/schedule?space=${ws.slug}&mode=everything`, { headers: ada.headers });
    expect(res.status).toBe(200);
    const s = res.body as unknown as ScheduleData;
    const shop = s.programs.find((x) => x.id === 'shop')!;
    expect(shop.lanes.map((l) => [l.kind, l.key, l.cards])).toEqual([['order', order, [a1, a2]], ['free', undefined, []]]);
    expect(shop.tray.map((l) => [l.key, l.first?.key])).toEqual([[search, b1]]);
    expect(shop.order).toEqual([a1, a2, b1]);
    // Each epic names what it shipped, with the day, and the order that carries it (VAN-3180).
    expect(shop.streams.map((x) => [x.key, x.open, x.shipped, x.recent.map((r) => r.key), x.order?.key])).toEqual([[cart, 2, 1, [a0], order], [search, 1, 0, [], undefined]]);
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
    // An epic under another reads as one of its own on its page.
    const pay = await plan('Pay at the cart', a2);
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
