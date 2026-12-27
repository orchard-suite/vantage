import { describe, expect, test } from 'bun:test';
import { lastNight, reviewCluster, roomRun } from './room.ts';
import { paceGoals, statusOf } from './overview.ts';
import { spaceMoves, type MovesIn } from './space-moves.ts';
import type { ProgramFacts } from '../program/facts.ts';
import { dayStart } from '../day.ts';
import type { FloorRun } from '../floor/read.ts';
import type { GoalsView } from '../tracking/goals-view.ts';
import type { Row } from '../tracking/read.ts';

const row = (key: string, over: Partial<Row> = {}): Row => ({ key, title: `Work ${key}`, state: 'Building', class: 'in-progress', kind: 'shop/work', kindName: 'Work', workspace: 'shop', holders: [], labels: {}, tags: [], updated: '2026-11-30', created: '2026-11-30', ...over });
const run = (id: string, over: Partial<FloorRun> = {}): FloorRun => ({ id, name: id, agent: { id: 'a1', name: 'shop', host: 'laptop', client: 'claude-code' }, person: { id: 'u1', name: 'Avery Example' }, state: 'working', live: true, item: { key: 'SHOP-1', workspace: 'shop', title: 'Ship it', state: 'building', class: 'in-progress' }, claimed: true, items: 1, last: null, started: '2026-12-01T09:00:00Z', heard: '2026-12-01T10:00:00Z', ended: null, stop: null, spend: null, asks: null, summary: 'Shipped the cache.', resumed: false, waits: null, job: null, left: [], ...over });

describe("the Overview's model (VAN-5044)", () => {
  test('raises two or more items in review as one cluster with one act, and none for one', () => {
    const c = reviewCluster([row('SHOP-1', { state: 'In review' }), row('SHOP-2'), row('SHOP-3', { state: 'Verifying' })]);
    expect(c).toEqual({ n: 2, keys: ['SHOP-1', 'SHOP-3'], ask: 'Review these 2 items with me as a set: SHOP-1, SHOP-3.' });
    expect(reviewCluster([row('SHOP-1', { state: 'In review' })])).toBeUndefined();
  });

  test('lists an agent run with its item, and its summary only once it finished', () => {
    expect(roomRun(run('r1'))).toEqual({ id: 'r1', agent: 'shop on laptop', for: 'Avery Example', state: 'working', live: true, item: { key: 'SHOP-1', title: 'Ship it', workspace: 'shop' }, at: '2026-12-01T10:00:00Z' });
    expect(roomRun(run('r2', { state: 'finished', item: null })).summary).toBe('Shipped the cache.');
  });

  test('last night is six in the evening before today', () => {
    const now = Date.now();
    expect(dayStart(now).getTime() - lastNight(now).getTime()).toBe(6 * 3_600_000);
  });
});

const page = { rows: [], total: 0 };
const facts = (over: Partial<ProgramFacts>): ProgramFacts => ({ today: '2026-12-10', next: [], stray: page, roadmap: [], milestones: page, waits: page, overdue: page, aging: page, overruns: page, budgets: page, orphan: page, closing: [], unproven: page, asks: page, risks: page, requests: page, proposals: page, insights: page, departures: page, agents: { load: [], delegated: 0, spend: [] }, pulse: { shipped: 0, filed: 0, closed: 0, acted: 0 }, ...over });
const space = (over: Partial<MovesIn>): MovesIn => ({ name: 'Shop', slug: 'shop', href: '/w/shop', today: '2026-12-10', ruling: [], rulingTotal: 0, proposed: 0, started: { rows: [], moves: { run: 0, machine: 0, person: 0, proof: 0, held: 0 } }, goals: { keeps: false, nextYear: true }, holds: { work: true, roadmap: true, records: true }, mirrored: false, shipped: 0, lined: false, ...over });

describe('the next moves (VAN-5059)', () => {
  test('leads with the move that moves the most, and starts only the work this space holds', () => {
    const item = (key: string, workspace: string) => ({ key, title: key, state: 'ready', workspace });
    const late = { rows: [item('SHOP-9', 'shop')], total: 1 };
    const here = spaceMoves(space({ facts: facts({ next: [{ stream: 'SHOP-1 Checkout', running: false, free: [item('SHOP-2', 'shop')], freeMore: 0, next: item('SHOP-2', 'shop'), skipped: [] }], overdue: late }) }));
    expect([here.lead?.id, here.lead?.acts[0]]).toEqual(['paused', { kind: 'start', label: 'Start SHOP-2', keys: ['SHOP-2'], primary: true }]);
    expect(here.lanes.do.map((m) => m.id)).toEqual(['overdue']);
    // A department's page names work its programs hold: it asks their lead, and never starts it for them.
    const above = spaceMoves(space({ facts: facts({ next: [{ stream: 'PAY-1 Refunds', running: false, free: [item('PAY-2', 'payments')], freeMore: 0, next: item('PAY-2', 'payments'), skipped: [] }] }) }));
    expect(above.lead?.acts.map((a) => a.kind)).toEqual(['sprout']);
  });
});

describe('the story (VAN-5044)', () => {
  test("reads the owner's word and story from the settings, and nothing when neither is set", () => {
    expect(statusOf({ status: { word: 'watch', story: 'Busy.', by: 'u1', on: '2026-12-01T00:00:00Z' } })).toEqual({ word: 'watch', story: 'Busy.', by: 'u1', on: '2026-12-01T00:00:00Z' });
    expect(statusOf({ status: { word: 'fine', by: 'u1' } })).toBeUndefined();
    expect(statusOf({})).toBeUndefined();
  });

  test("puts each goal against its own period's pace, the least done first, and leaves a dropped one out", () => {
    const goal = (key: string, progress: number, pace: number | undefined, behind: boolean, state = 'Open') => ({ key, title: key, state, class: 'in-progress' as const, goal: { progress, ...(pace !== undefined ? { pace } : {}), ...(behind ? { behind: true } : {}), attested: 0, basis: 'measure' as const, attestations: { count: 0, points: 0 }, measure: {} }, children: [] });
    const v = { workspace: 'shop', year: 2026, kinds: [], goals: [goal('SG-1', 0.9, 0.94, false), goal('SG-2', 0.4, 1, true), goal('SG-3', 0, 0.94, true, 'dropped'), goal('SG-4', 0.1, undefined, false)], total: 4, years: [2026] } as unknown as GoalsView;
    const g = paceGoals(v, '2026-12-10');
    expect([g.daysLeft, g.rows.map((r) => [r.key, r.pace, r.behind, r.href])]).toEqual([21, [['SG-4', undefined, false, '/w/shop/work/SG-4'], ['SG-2', 1, true, '/w/shop/work/SG-2'], ['SG-1', 0.94, false, '/w/shop/work/SG-1']]]);
  });
});
