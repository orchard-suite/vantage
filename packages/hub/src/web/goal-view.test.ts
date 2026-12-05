/** A workspace's goals for a year on the hub's pages (VAN-3085, VAN-3105). */
import { describe, expect, test } from 'bun:test';
import type { GoalView } from '../tracking/goal.ts';
import { otherYears, type GoalsView } from '../tracking/goals-view.ts';
import { goalsBody } from './goal-view.ts';

const GOAL: GoalView = {
  progress: 0.75,
  attributed: 0.6,
  attested: 0.15,
  basis: 'children',
  own: { share: 20, progress: 0.4 },
  attestations: { count: 1, points: 15, last: '2027-03-02T10:00:00.000Z' },
  measure: { baseline: 40, target: 20, current: 25, unit: 'k USD', share: 0.75, how: 'manual', readings: 2, last: '2027-03-01T10:00:00.000Z' },
  children: { total: 2, closed: 1, rolled: 0.5, rows: [{ key: 'TEAM-1', title: 'Deploy daily', state: 'active', workspace: 'team', share: 60, progress: 1, attributed: 1, attested: 0 }, { key: 'PER-4', title: 'Lead the migration', state: 'active', workspace: 'ada', share: 30, progress: 0.4, attributed: 0.4, attested: 0, closed: true }] },
  toward: { total: 3, done: 1, counts: { 'not-started': 1, 'in-progress': 1, done: 1, parked: 0 } },
  parents: [{ key: 'ORG-1', title: 'Grow the business', workspace: 'org', share: 25 }],
  weights: 'the shares under DEPT-1 sum to 90, not 100',
  period: { start: '2027-01-01', end: '2027-12-31' },
};

describe("a workspace's goals for a year", () => {
  test('nests children under parents and marks a parent in another workspace', () => {
    const v: GoalsView = {
      workspace: 'team',
      year: 2027,
      kinds: [{ prefix: 'TEAM', name: 'Team goals' }],
      total: 2,
      years: [2026],
      goals: [{ key: 'TEAM-1', title: 'Deploy daily', state: 'active', class: 'in-progress', weight: 60, above: 'DEPT-1', goal: GOAL, children: [{ key: 'TEAM-2', title: 'Fast tests', state: 'draft', class: 'not-started', goal: { basis: 'none', attested: 0, attestations: { count: 0, points: 0 }, measure: { how: 'manual', readings: 0 }, children: { total: 0, closed: 0, rows: [] }, parents: [], toward: { total: 0, done: 0, counts: { 'not-started': 0, 'in-progress': 0, done: 0, parked: 0 } } }, children: [] }] }],
    };
    const html = goalsBody(v, 'Team');
    expect(html).toContain('Goals for 2027');
    expect(html).toContain('href="/w/team/goals?year=2026"');
    expect(html).not.toContain('href="/w/team/goals?year=2028"');
    expect(html).toContain('under ORG-1 (25%)');
    expect(html).toContain('style="--depth:1"');
    expect(html).toContain('Not measured yet');
  });

  test('a workspace with no goal kind says it has no goals', () => {
    expect(goalsBody({ workspace: 'team', year: 2027, kinds: [], goals: [], total: 0, years: [] }, 'Team')).toContain('No goals here yet.');
  });
});

describe('the years a goals page offers', () => {
  test('each year that holds goals, and this year and next, never the year shown', () => {
    expect(otherYears([2024, 2026], 2026, 2026)).toEqual([2024, 2027]);
    expect(otherYears([], 2026, 2026)).toEqual([2027]);
    expect(otherYears([2027], 2027, 2026)).toEqual([2026]);
  });
});
