/** Monte Carlo over measured flow (VAN-3030): waits shift a forecast, lanes queue an owner's work, a milestone goes at risk at its 85th percentile, and the critical path runs through waits with each item's slack. */
import { describe, expect, test } from 'bun:test';
import type { Flow, Group } from './flow.ts';
import { growthAt, type Epic } from './growth.ts';
import { needKey } from './basis.ts';
import { criticalPath, simulate, type PlanItem } from './simulate.ts';

const group = (samples: number[], done = samples.length): Group => ({ done, perDay: done / 90, cycle: { n: samples.length, p50: 0, p85: 0 }, throughput: { n: 1, p50: 0, p85: 0 }, samples: [...samples].sort((a, b) => a - b), sized: [...samples].sort((a, b) => a - b).map((cycle) => ({ cycle })) });
const sizedGroup = (sized: { cycle: number; size: string; weight: number }[]): Group => ({ ...group(sized.map((s) => s.cycle)), sized: [...sized].sort((a, b) => a.cycle - b.cycle) });
const flowOf = (all: number[], owners: Record<string, number[]> = {}, days = 90): Flow => ({ from: '', to: '', days, weeks: 12, all: group(all), made: new Map(), kind: new Map(), owner: new Map(Object.entries(owners).map(([k, v]) => [k, group(v, 90)])), scope: new Map(), agent: new Map() });
const item = (id: string, x: Partial<PlanItem> = {}): PlanItem => ({ id, key: id.toUpperCase(), kind: 'SW', owner: null, class: 'not-started', waits: [], outside: [], parts: [], ...x });
const TODAY = '2026-12-01';
// Five days every time, and a lane per owner wide enough that nothing queues unless a test says so.
const FIVE = flowOf([5, 5, 5, 5, 5]);
const wide = new Map([['', 10]]);

describe('forecasts', () => {
  test('an item that waits on another starts after it finishes, so its forecast moves out by the other one', () => {
    const alone = simulate({ today: TODAY, items: [item('a'), item('b')], milestones: [] }, FIVE, { capacity: wide });
    expect(alone.items['b']).toMatchObject({ p50: '2026-12-06', p85: '2026-12-06' });
    const chained = simulate({ today: TODAY, items: [item('a'), item('b', { waits: ['a'] }), item('c', { waits: ['b'] })], milestones: [] }, FIVE, { capacity: wide });
    expect(chained.items['b']).toMatchObject({ p50: '2026-12-11', waits: ['A'] });
    expect(chained.items['c']!.p85).toBe('2026-12-16');
    // A wait on something no longer open, or on an outside ticket, holds nothing back; the ticket is named.
    const done = simulate({ today: TODAY, items: [item('b', { waits: ['gone'], outside: ['OPS-1'] })], milestones: [] }, FIVE, { capacity: wide });
    expect(done.items['b']).toMatchObject({ p50: '2026-12-06', outside: ['OPS-1'], waits: [] });
  });

  test('an item that waits on the day it starts begins that day, and the items after it move out with it (VAN-3140)', () => {
    const dated = simulate({ today: TODAY, items: [item('a', { starts: '2026-12-11' }), item('b', { waits: ['a'] })], milestones: [] }, FIVE, { capacity: wide });
    expect(dated.items['a']!.p50).toBe('2026-12-16');
    expect(dated.items['b']!.p50).toBe('2026-12-21');
    // A day already past holds nothing back.
    expect(simulate({ today: TODAY, items: [item('a', { starts: '2026-11-20' })], milestones: [] }, FIVE, { capacity: wide }).items['a']!.p50).toBe('2026-12-06');
  });

  test("an owner's lane works as many items at once as the estate states, or as Little's law measures", () => {
    const items = [item('a', { owner: 'user:ada' }), item('b', { owner: 'user:ada' }), item('c', { owner: 'user:ada' })];
    const one = simulate({ today: TODAY, items, milestones: [] }, FIVE, { capacity: new Map([['user:ada', 1]]) });
    expect(['a', 'b', 'c'].map((id) => one.items[id]!.p50)).toEqual(['2026-12-06', '2026-12-11', '2026-12-16']);
    const two = simulate({ today: TODAY, items, milestones: [] }, FIVE, { capacity: new Map([['user:ada', 2]]) });
    expect(two.items['c']!.p50).toBe('2026-12-11');
    // Measured: 90 done in 90 days at a mean of 5 days is five at once.
    const measured = simulate({ today: TODAY, items, milestones: [] }, flowOf([5, 5, 5, 5, 5], { 'user:ada': [5, 5, 5, 5, 5] }));
    expect(measured.items['c']).toMatchObject({ p50: '2026-12-06', lane: 5, basis: { group: 'owner', name: 'user:ada', n: 5 } });
  });

  test('each team works at its own pace, and one with no history counts on the hours it states (VAN-3050)', () => {
    const flow: Flow = { ...FIVE, scope: new Map([['payments', { ...group([2, 2, 2, 2, 2]), done: 45, perDay: 0.5 }], ['orders', group([1])]]) };
    const part = (id: string, scope: string, x: Partial<PlanItem> = {}): PlanItem => item(id, { scope, size: 'M', weight: 30, ...x });
    const items = [item('e', { parts: ['a', 'b', 'c', 'd'] }), part('a', 'payments', { owner: 'user:ada' }), part('b', 'payments', { owner: 'user:bob' }), part('c', 'orders'), part('d', 'orders')];
    const f = simulate({ today: TODAY, items, milestones: [] }, flow, { hours: new Map([['orders', 14]]), needs: new Map([[needKey('SW', 'M'), 6]]) });
    // One team is one lane, whoever owns the items; 6 hours at 14 a week is 3 days, one after another.
    expect(['a', 'b', 'c', 'd'].map((id) => f.items[id]!.p50)).toEqual(['2026-12-03', '2026-12-05', '2026-12-04', '2026-12-07']);
    expect(f.items['d']).toMatchObject({ start: '2026-12-04', laneBy: 'hours', basis: { group: 'stated', name: 'orders', n: 1, hours: 14 } });
    expect(f.items['e']).toMatchObject({ p50: '2026-12-07', teams: [{ scope: 'orders', parts: 2, n: 1, measured: false, hours: 14 }, { scope: 'payments', parts: 2, n: 5, measured: true }] });
    // With no hours stated it draws from all work, and says its own team is new.
    expect(simulate({ today: TODAY, items, milestones: [] }, flow).items['c']!.basis).toMatchObject({ group: 'all', fresh: { scope: 'orders', n: 1 } });
  });

  test("a line of the lineup holds no work back: one owner's lines share the owner's lane, so no epic runs faster than its owner works (VAN-3211)", () => {
    const run = { id: 'L1', key: 'SW-1', running: true };
    const idle = { id: 'L2', key: 'SW-2', running: false };
    const items = [item('a', { owner: 'user:ada', line: run }), item('b', { owner: 'user:ada', line: run }), item('c', { owner: 'user:ada', line: idle })];
    const f = simulate({ today: TODAY, items, milestones: [] }, FIVE, { capacity: new Map([['user:ada', 1]]) });
    expect(['a', 'b', 'c'].map((id) => f.items[id]!.p50)).toEqual(['2026-12-06', '2026-12-11', '2026-12-16']);
    expect(f.items['c']).toMatchObject({ lane: 1, line: { key: 'SW-2', running: false } });
  });

  test('a chain of waits finishes later at each link even when cycle times measure near zero: a measured lane works no faster than it finished', () => {
    // Ten items finished in ten days, each within an hour of starting: one slot, one item a day.
    const quick = flowOf([0, 0, 0, 0, 0.1], { 'user:ada': [0, 0, 0, 0, 0.1] }, 10);
    const owner = new Map([['user:ada', { ...group([0, 0, 0, 0, 0.1]), done: 10, perDay: 1 }]]);
    const flow: Flow = { ...quick, owner, all: { ...quick.all, done: 10, perDay: 1 } };
    const chain = [item('a', { owner: 'user:ada' }), item('b', { waits: ['a'] }), item('c', { owner: 'user:ada', waits: ['b'] }), item('d', { waits: ['c'] })];
    const f = simulate({ today: TODAY, items: chain, milestones: [] }, flow);
    expect(['a', 'b', 'c', 'd'].map((id) => f.items[id]!.p50)).toEqual(['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
    // A stated lane is taken as stated: the same chain at near-zero cycle times stays on one day.
    const stated = simulate({ today: TODAY, items: chain, milestones: [] }, flow, { capacity: new Map([['user:ada', 1], ['', 1]]) });
    expect(stated.items['d']!.p50).toBe('2026-12-02');
  });

  test('an item under way draws from the cycle times longer than its age; with nothing measured, it has no forecast', () => {
    const f = simulate({ today: TODAY, items: [item('a', { class: 'in-progress', started: '2026-11-28' })], milestones: [] }, flowOf([2, 10, 10, 10, 10]), { capacity: wide });
    expect(f.items['a']!.p85).toBe('2026-12-08');
    const none = simulate({ today: TODAY, items: [item('a'), item('b', { waits: ['a'] })], milestones: [] }, flowOf([]));
    expect(none.items).toEqual({});
    expect(none.unforecast).toEqual(['A', 'B']);
  });

  test('an epic gains parts as epics like it did, and its day counts them', () => {
    const at = Date.parse(TODAY);
    const day = (n: number): number => at - n * 86_400_000;
    // Each past epic began with two parts, gained two more on its tenth day, and ended on its twelfth.
    const past = Array.from({ length: 5 }, (_, i): Epic => ({ id: `p${i}`, kind: 'SW', began: day(40 + i), ended: day(28 + i), joined: [day(41 + i), day(41 + i), day(30 + i), day(30 + i)] }));
    const epic = (x: Partial<PlanItem> = {}): PlanItem[] => [item('e', { class: 'in-progress', started: new Date(at).toISOString(), parts: ['a', 'b'], ...x }), item('a'), item('b')];
    const day85 = (items: PlanItem[], epics: readonly Epic[]) => simulate({ today: TODAY, items, milestones: [] }, FIVE, { capacity: wide, growth: growthAt(epics, at) }).items['e'];
    // Two open parts take five days; the two that join on day ten take five more.
    expect(day85(epic(), past)).toMatchObject({ p50: '2026-12-16', basis: { group: 'parts', n: 2, more: { p50: 2, p85: 2 } } });
    // At twenty days old none of them was still open, so nothing says it grows.
    expect(day85(epic({ started: new Date(day(20)).toISOString() }), past)!.p50).toBe('2026-12-06');
    // Work copied from another tracker grows at that tracker's pace, and teaches the hub's own work nothing.
    const copied = past.map((p) => ({ ...p, kind: 'OPS', copied: true }));
    expect(day85(epic(), copied)!.basis.more).toBeUndefined();
    expect(day85(epic({ copied: true }), copied)!.basis.more).toEqual({ p50: 2, p85: 2 });
  });

  test('asked about one item alone, a forecast says the day the whole plan says', () => {
    const items = [item('a', { owner: 'user:ada' }), item('b', { owner: 'user:ada' }), item('c', { owner: 'user:bob', waits: ['b'] }), item('d', { owner: 'user:cy' })];
    const flow = flowOf([1, 2, 3, 5, 8, 13], { 'user:ada': [1, 2, 3, 5, 8, 13], 'user:bob': [2, 4, 6, 8, 10] });
    const all = simulate({ today: TODAY, items, milestones: [] }, flow).items['c'];
    const one = simulate({ today: TODAY, items, milestones: [] }, flow, { only: 'c' });
    expect(one.items['c']).toEqual(all!);
    expect(Object.keys(one.items).sort()).toEqual(['a', 'b', 'c']);
  });

  test('a milestone finishes with its last item, and is at risk when its 85th percentile passes its date', () => {
    const plan = (date: string) => ({ today: TODAY, items: [item('a'), item('b', { waits: ['a'] }), item('p', { parts: ['a', 'b'] })], milestones: [{ id: 'm', key: 'PLANM-1', date, toward: ['p'] }] });
    const spread = flowOf([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    const late = simulate(plan('2026-12-10'), spread, { capacity: wide });
    expect(late.milestones['m']!.atRisk).toBe(true);
    expect(late.milestones['m']!.p85! > '2026-12-10').toBe(true);
    const fine = simulate(plan('2027-01-31'), spread, { capacity: wide });
    expect(fine.milestones['m']).toMatchObject({ atRisk: false, date: '2027-01-31' });
    expect(fine.milestones['m']!.p50! <= fine.milestones['m']!.p85!).toBe(true);
    // The parent finishes with its last part.
    expect(fine.items['p']!.p85).toBe(fine.items['b']!.p85);
  });
});

describe('the critical path', () => {
  test('runs through the chain of waits that sets the finish; items off it have slack', () => {
    // a (3) then b (4) then d (2); c (1) also feeds d.
    const deps = new Map<string, string[]>([['a', []], ['b', ['a']], ['c', []], ['d', ['b', 'c']], ['e', []]]);
    const days: Record<string, number> = { a: 3, b: 4, c: 1, d: 2, e: 2 };
    const r = criticalPath(['d', 'e'], deps, (id) => days[id]!, (id) => id.toUpperCase(), (x) => `+${x}`);
    expect(r.path.map((s) => s.key)).toEqual(['A', 'B', 'D']);
    expect(r.path.map((s) => s.finish)).toEqual(['+3', '+7', '+9']);
    expect(Object.fromEntries(r.slack.map((s) => [s.key, s.slack]))).toEqual({ A: 0, B: 0, D: 0, C: 6, E: 7 });
  });

  test('a milestone forecast carries its path and slack', () => {
    const f = simulate({ today: TODAY, items: [item('a'), item('b', { waits: ['a'] }), item('c')], milestones: [{ id: 'm', key: 'PLANM-1', date: null, toward: ['b', 'c'] }] }, FIVE, { capacity: wide });
    expect(f.milestones['m']!.path.map((s) => [s.key, s.finish, s.slack])).toEqual([['A', '2026-12-06', 0], ['B', '2026-12-11', 0]]);
    expect(f.milestones['m']!.slack.find((s) => s.key === 'C')!.slack).toBe(5);
  });

  test('3058: an item draws from finished items of its size when five finished, and otherwise from all of them scaled by its size', () => {
    const m = Array.from({ length: 5 }, () => ({ cycle: 3, size: 'M', weight: 3 }));
    const l = Array.from({ length: 5 }, () => ({ cycle: 10, size: 'L', weight: 5 }));
    const flow: Flow = { ...flowOf([]), all: sizedGroup([...m, ...l]) };
    const large = simulate({ today: TODAY, items: [item('a', { size: 'L', weight: 5 })], milestones: [] }, flow, { capacity: wide });
    expect(large.items['a']).toMatchObject({ p50: '2026-12-11', basis: { group: 'all', n: 5, size: 'L' } });
    // No XL finished: each cycle time is scaled from its own size to XL's weight, 8.
    const xl = simulate({ today: TODAY, items: [item('a', { size: 'XL', weight: 8 })], milestones: [] }, { ...flowOf([]), all: sizedGroup(m) }, { capacity: wide });
    expect(xl.items['a']).toMatchObject({ p50: '2026-12-09', basis: { group: 'all', scaled: 'XL' } });
    // An item with no size draws as before.
    expect(simulate({ today: TODAY, items: [item('a')], milestones: [] }, { ...flowOf([]), all: sizedGroup(m) }, { capacity: wide }).items['a']!.p50).toBe('2026-12-04');
  });
});
