/** A goal on the hub's pages (VAN-3085, VAN-3105): one bar in two shades, both parts over time, its forms, its attestations, its children, and a workspace's goals for a year. */
import { describe, expect, test } from 'bun:test';
import type { GoalView } from '../tracking/goal.ts';
import { otherYears, type GoalsView } from '../tracking/goals-view.ts';
import { goalSection, goalsBody, partsChart, progressBar, type GoalPage } from './goal-view.ts';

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

const PAGE: GoalPage = {
  history: [
    { at: '2027-02-01T00:00:00.000Z', attributed: 0.4, attested: 0 },
    { at: '2027-03-02T10:00:00.000Z', attributed: 0.6, attested: 0.15 },
  ],
  attestations: [{ at: '2027-03-02T10:00:00.000Z', points: 15, note: 'The vendor contract, closed by phone.' }],
  author: true,
  attests: true,
};

describe('a goal on its page', () => {
  test('its section shows one bar in two shades, both parts over time, its forms, the attestations, the owner beside the children, and what works toward it', () => {
    const html = goalSection('DEPT-1', GOAL, PAGE, 'dept');
    expect(html).toContain('<b>75%</b>');
    expect(html).toContain('<i class="gl-a" style="width:60.0%"></i><i class="gl-t" style="width:15.0%"></i>');
    expect(html).toContain('aria-label="DEPT-1 progress: 75%, 60% attributed, 15% attested"');
    expect(html).toContain("Attributed 60%, by its children and its owner's own work, by share");
    expect(html).toContain('Attested 15%, by its owner');
    expect(html).toContain('aria-label="2 changes from 2027-02-01 to 2027-03-02, now 75%: 60% attributed, 15% attested"');
    expect(html).toContain('class="gl-area-t"');
    expect(html).toContain('data-api="/api/v1/items/DEPT-1/measure"');
    expect(html).toContain('data-api="/api/v1/items/DEPT-1/attest"');
    expect(html).toContain('Attested by its owner, 15 points');
    expect(html).toContain('The vendor contract, closed by phone.');
    expect(html).toContain("Its owner's own work</span><span class=\"m\">20%</span>");
    expect(html).toContain('href="/w/team/work/TEAM-1"');
    // A child the reader may not open shows its title, share, and progress, and no link (VAN-3108).
    expect(html).toContain('<span class="k" title="Its title and progress show here; you may not open it">PER-4</span><span class="t">Lead the migration</span><span class="m">30%</span>');
    expect(html).not.toContain('href="/w/ada/work/PER-4"');
    expect(html).toContain('3 items link toward it; 1 done.');
    expect(html).toContain('Weights: the shares under DEPT-1 sum to 90, not 100.');
    expect(html).toContain('href="/w/dept/goals?year=2027"');
    expect(html).toContain('Part of <a class="link" href="/w/org/work/ORG-1">ORG-1</a> Grow the business <span class="gl-basis">25% of it</span>');
  });

  test('a reader gets no form, one not its owner no attest form, and a goal read from a source no measure form', () => {
    const reader = goalSection('DEPT-1', GOAL, { ...PAGE, author: false, attests: false }, 'dept');
    expect(reader).not.toContain('work-measure');
    expect(reader).not.toContain('work-attest');
    expect(goalSection('DEPT-1', GOAL, { ...PAGE, attests: false }, 'dept')).not.toContain('work-attest');
    const sourced = goalSection('DEPT-1', { ...GOAL, measure: { ...GOAL.measure, how: 'source', reads: 'catalog:svc#open' } }, PAGE, 'dept');
    expect(sourced).not.toContain('work-measure');
    expect(sourced).toContain('Updated from catalog:svc#open each time its connector runs.');
  });

  test('nothing measured reads in words, and an attested part alone still draws', () => {
    expect(progressBar({ attested: 0 }, 'x')).toContain('Not measured yet');
    expect(partsChart([])).toContain('No measure or attestation yet.');
    expect(progressBar({ attested: 0.2 }, 'x')).toContain('aria-label="x: 20%, nothing attributed, 20% attested"');
  });
});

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
