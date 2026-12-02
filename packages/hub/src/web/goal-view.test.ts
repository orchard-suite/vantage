/** A goal on the hub's pages (VAN-3085): its progress, its measure chart, its form, its children, and a workspace's goals for a year. */
import { describe, expect, test } from 'bun:test';
import type { GoalView } from '../tracking/goal.ts';
import { otherYears, type GoalsView } from '../tracking/goals-view.ts';
import { goalSection, goalsBody, measureChart, progressBar } from './goal-view.ts';

const GOAL: GoalView = {
  progress: 0.75,
  basis: 'measure',
  measure: { baseline: 40, target: 20, current: 25, unit: 'k USD', share: 0.75, how: 'manual', readings: 2, last: '2027-03-01T10:00:00.000Z' },
  children: { total: 2, hidden: 1, rolled: 0.5, rows: [{ key: 'TEAM-1', title: 'Deploy daily', state: 'active', workspace: 'team', weight: 60, progress: 1 }] },
  toward: { total: 3, done: 1, counts: { 'not-started': 1, 'in-progress': 1, done: 1, parked: 0 } },
  parents: [{ key: 'ORG-1', title: 'Grow the business', workspace: 'org', share: 25 }],
  weights: 'the weights of the goals under DEPT-1 sum to 90, not 100',
  period: { start: '2027-01-01', end: '2027-12-31' },
};

describe('a goal on its page', () => {
  test('its section shows progress, the chart, a measure form for an author, children, and what works toward it', () => {
    const html = goalSection('DEPT-1', GOAL, [{ at: '2027-02-01T00:00:00.000Z', value: 30 }, { at: '2027-03-01T10:00:00.000Z', value: 25 }], true, 'dept');
    expect(html).toContain('<b>75%</b>');
    expect(html).toContain('by its measure');
    expect(html).toContain('aria-label="2 measures from 2027-02-01 to 2027-03-01, now 25 k USD"');
    expect(html).toContain('Target 20 k USD');
    expect(html).toContain('data-api="/api/v1/items/DEPT-1/measure"');
    expect(html).toContain('href="/w/team/work/TEAM-1"');
    expect(html).toContain('1 more you may not see.');
    expect(html).toContain('3 items link toward it; 1 done.');
    expect(html).toContain('Weights: the weights of the goals under DEPT-1 sum to 90, not 100.');
    expect(html).toContain('href="/w/dept/goals?year=2027"');
    expect(html).toContain('Part of <a class="link" href="/w/org/work/ORG-1">ORG-1</a> Grow the business <span class="gl-basis">25% of it</span>');
  });

  test('a reader, or a goal read from a source, gets no form', () => {
    expect(goalSection('DEPT-1', GOAL, [], false, 'dept')).not.toContain('work-measure');
    const sourced = goalSection('DEPT-1', { ...GOAL, measure: { ...GOAL.measure, how: 'source', reads: 'catalog:svc#open' } }, [], true, 'dept');
    expect(sourced).not.toContain('work-measure');
    expect(sourced).toContain('Read from <code>catalog:svc#open</code>');
  });

  test('nothing measured reads in words', () => {
    expect(progressBar(undefined, 'x')).toContain('Not measured yet');
    expect(measureChart([], GOAL.measure)).toContain('No measure yet.');
  });
});

describe("a workspace's goals for a year", () => {
  test('nests children under parents, marks a parent in another workspace, and warns on weights', () => {
    const v: GoalsView = {
      workspace: 'team',
      year: 2027,
      kinds: [{ prefix: 'TEAM', name: 'Team goals' }],
      total: 2,
      weights: "the weights of this workspace's top goals for 2027 sum to 60, not 100",
      years: [2026],
      goals: [{ key: 'TEAM-1', title: 'Deploy daily', state: 'active', class: 'in-progress', weight: 60, above: 'DEPT-1', goal: GOAL, children: [{ key: 'TEAM-2', title: 'Fast tests', state: 'draft', class: 'not-started', goal: { basis: 'none', measure: { how: 'manual', readings: 0 }, children: { total: 0, hidden: 0, rows: [] }, parents: [], toward: { total: 0, done: 0, counts: { 'not-started': 0, 'in-progress': 0, done: 0, parked: 0 } } }, children: [] }] }],
    };
    const html = goalsBody(v, 'Team');
    expect(html).toContain('Goals for 2027');
    expect(html).toContain('href="/w/team/goals?year=2026"');
    expect(html).not.toContain('href="/w/team/goals?year=2028"');
    expect(html).toContain('under ORG-1 (25%)');
    expect(html).toContain('style="--depth:1"');
    expect(html).toContain('Not measured yet');
    expect(html).toContain("Weights: the weights of this workspace's top goals for 2027 sum to 60, not 100.");
  });

  test('a workspace with no goal kind says how to make one', () => {
    expect(goalsBody({ workspace: 'team', year: 2027, kinds: [], goals: [], total: 0, years: [] }, 'Team')).toContain('base: goal');
  });
});

describe('the years a goals page offers', () => {
  test('each year that holds goals, and this year and next, never the year shown', () => {
    expect(otherYears([2024, 2026], 2026, 2026)).toEqual([2024, 2027]);
    expect(otherYears([], 2026, 2026)).toEqual([2027]);
    expect(otherYears([2027], 2027, 2026)).toEqual([2026]);
  });
});
