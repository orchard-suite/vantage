import { describe, expect, test } from 'bun:test';
import { lastNight, reviewCluster, roomRun } from './room.ts';
import { draftStory, paceGoals, statusOf } from './overview.ts';
import { dayStart } from '../day.ts';
import type { FloorRun } from '../floor/read.ts';
import type { GoalsView } from '../tracking/goals-view.ts';
import type { Row } from '../tracking/read.ts';

const row = (key: string, over: Partial<Row> = {}): Row => ({ key, title: `Work ${key}`, state: 'Building', class: 'in-progress', kind: 'shop/work', kindName: 'Work', workspace: 'shop', holders: [], labels: {}, updated: '2026-11-30', created: '2026-11-30', ...over });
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

describe('the story (VAN-5044)', () => {
  test('drafts a sentence for each fact with something to say, its numbers as links', () => {
    const parts = draftStory({ shipped: 12, decided: 6, newest: { ref: 'SHOP-6047', title: 'Builds its own collector', href: '/r' }, review: { n: 23, href: '/w' }, next: 21, ordered: false, goals: { behind: 7, total: 13, daysLeft: 22, href: '/g' } });
    expect(parts.map((p) => p.text).join('')).toBe('12 items shipped in two weeks, and 6 decisions this week, the newest SHOP-6047 (Builds its own collector). 23 items wait in review. 21 are next, with no order. 7 of 13 goals are behind pace, with 22 days left in the year.');
    expect(parts.filter((p) => p.href).map((p) => p.href)).toEqual(['/r', '/w', '/g']);
    expect(draftStory({ shipped: 0, decided: 0, review: { n: 0, href: '/w' }, next: 0, ordered: false, goals: { behind: 0, total: 1, daysLeft: 1, href: '/g' } }).map((p) => p.text).join('')).toBe('Nothing shipped in two weeks. The one goal is on pace, with 1 day left in the year.');
  });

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
