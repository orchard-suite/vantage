import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rectsOverlap } from '../geometry.ts';
import { GOAL_GOLDENS, goalGoldenPath, goalSignature } from '../golden.ts';
import { RULES } from '../style.ts';
import { textWidth } from '../text/measure.ts';
import { GOALS_FIXTURE as DATA, goalForest } from './fixture.ts';
import { densityOf, layoutGoals } from './tree.ts';
import type { GoalMark, GoalNode, GoalTreeLayout } from './types.ts';

const G = RULES.goals;
const root = join(import.meta.dir, '..', '..', '..', '..');

const of = <T extends GoalMark['t']>(l: GoalTreeLayout, t: T): Extract<GoalMark, { t: T }>[] => l.marks.filter((m): m is Extract<GoalMark, { t: T }> => m.t === t);
const goalOf = (l: GoalTreeLayout, key: string): Extract<GoalMark, { t: 'goal' }> => of(l, 'goal').find((g) => g.key === key)!;
const lineTo = (l: GoalTreeLayout, key: string): Extract<GoalMark, { t: 'branch' }>[] => of(l, 'branch').filter((b) => b.to === key);

describe('a goal tree', () => {
  const l = layoutGoals(DATA);

  test('the top goals stand at the head, and each goal under the goal it is part of', () => {
    expect(of(l, 'goal').filter((g) => g.top).map((g) => g.key)).toEqual(['AGL-1', 'BCN-52']);
    for (const b of of(l, 'branch').filter((x) => x.bend !== 'extra')) expect(goalOf(l, b.to).cy).toBeGreaterThan(goalOf(l, b.from).cy);
    // Side by side, goals under one goal stand in the order the hub gave them.
    expect(goalOf(l, 'TGL-1').cx).toBeLessThan(goalOf(l, 'TGL-2').cx);
    expect(goalOf(l, 'AGL-1').cx).toBeCloseTo((goalOf(l, 'TGL-1').cx + goalOf(l, 'TGL-2').cx) / 2, 0);
  });

  test('each branch is as wide as its share of the goal above it', () => {
    const trunk = G.density[l.density].trunk;
    expect(lineTo(l, 'TGL-1')[0]!.w).toBeCloseTo(0.6 * trunk);
    expect(lineTo(l, 'TGL-2')[0]!.w).toBeCloseTo(0.4 * trunk);
    // The lines leave the goal above side by side, as one trunk.
    const [a, b] = [lineTo(l, 'TGL-1')[0]!, lineTo(l, 'TGL-2')[0]!];
    expect(b.x1 - a.x1).toBeCloseTo((a.w + b.w) / 2);
    // A goal with no share takes an even part, and shares over the whole are cut down together.
    const even = layoutGoals({ goals: [{ key: 'A-1', title: 'Top', parents: [] }, { key: 'A-2', title: 'One', parents: [{ key: 'A-1' }] }, { key: 'A-3', title: 'Two', parents: [{ key: 'A-1' }] }] });
    expect(of(even, 'branch').map((x) => x.w)).toEqual([G.density.roomy.trunk / 2, G.density.roomy.trunk / 2]);
    const over = layoutGoals({ goals: [{ key: 'A-1', title: 'Top', parents: [] }, { key: 'A-2', title: 'One', parents: [{ key: 'A-1', share: 1 }] }, { key: 'A-3', title: 'Two', parents: [{ key: 'A-1', share: 1 }] }] });
    expect(of(over, 'branch').reduce((sum, x) => sum + x.w, 0)).toBeCloseTo(G.density.roomy.trunk);
  });

  test('each goal carries its ring: two parts, its pace, whether it is behind, and its confidence', () => {
    const g = goalOf(l, 'BCN-49');
    expect(g.parts).toEqual({ attributed: 0.2, attested: 0 });
    expect([g.pace, g.behind, g.confidence]).toEqual([0.1, true, 'low']);
    expect(goalOf(l, 'BCN-46').parts).toEqual({ attributed: 0.7, attested: 0.22 });
    expect(goalOf(l, 'BCN-46').pct?.text).toBe('92');
    // A goal not measured yet has an empty ring.
    expect(goalOf(l, 'BCN-52').parts).toBeUndefined();
    expect(goalOf(l, 'BCN-52').pct?.text).toBe('–');
    expect(goalOf(l, 'BCN-50').facts?.text).toBe('BCN-50 · 70% share · Ada');
  });

  test('a goal with several parents is drawn once, with a line to each', () => {
    expect(of(l, 'goal').filter((g) => g.key === 'PAY-4')).toHaveLength(1);
    expect(lineTo(l, 'PAY-4').map((b) => [b.from, b.bend])).toEqual([['TGL-1', 'fan'], ['TGL-2', 'extra']]);
    expect(lineTo(l, 'PAY-4')[1]!.w).toBeCloseTo(0.2 * G.density[l.density].trunk);
  });

  test('a goal above the cut is drawn quiet, and one the reader may not open has no page', () => {
    expect(of(l, 'goal').filter((g) => g.quiet).map((g) => g.key)).toEqual(['AGL-1', 'TGL-1']);
    const closed = layoutGoals({ goals: [{ key: 'A-1', title: 'Above', parents: [], quiet: true }, { key: 'A-2', title: 'Mine', url: '/w/shop/work/A-2', parents: [{ key: 'A-1' }] }] });
    expect(of(closed, 'goal').map((g) => g.url)).toEqual([undefined, '/w/shop/work/A-2']);
  });

  test('a goal that is part of nothing stands apart, under its own head', () => {
    const head = of(l, 'head')[0]!;
    expect(head.label.text).toBe('Part of nothing');
    expect(head.note.text).toBe('1 · no goal above it and none under it');
    expect(goalOf(l, 'BCN-52').y).toBeGreaterThan(head.y);
    expect(Math.max(...of(l, 'goal').filter((g) => g.key !== 'BCN-52').map((g) => g.y + g.h))).toBeLessThan(head.y);
  });

  test('goals that are each part of the next are each drawn once, and no goals says so', () => {
    const ring: GoalNode[] = [{ key: 'A-1', title: 'One', parents: [{ key: 'A-2' }] }, { key: 'A-2', title: 'Two', parents: [{ key: 'A-1' }] }];
    expect(of(layoutGoals({ goals: ring }), 'goal').map((g) => g.key).sort()).toEqual(['A-1', 'A-2']);
    expect(of(layoutGoals({ goals: [] }), 'note')[0]!.label.text).toBe('No goals to draw.');
  });

  test('a line of sight is a line straight down', () => {
    const line = layoutGoals({ goals: [{ key: 'A-1', title: 'Top', parents: [] }, { key: 'A-2', title: 'Middle', parents: [{ key: 'A-1', share: 0.5 }] }, { key: 'A-3', title: 'Mine', parents: [{ key: 'A-2', share: 0.25 }] }] });
    expect(new Set(of(line, 'goal').map((g) => g.cx)).size).toBe(1);
    expect(of(line, 'branch').every((b) => b.bend === 'fan' && b.x1 === b.x2)).toBe(true);
  });

  test("the example's goals are the fixture's, as a hub would answer them", () => {
    expect(JSON.parse(readFileSync(join(root, 'examples', 'goals', 'goals.json'), 'utf8'))).toEqual(JSON.parse(JSON.stringify(DATA)));
  });
});

describe('a goal tree on the page it is given', () => {
  const title = 'Move every service to the new pipeline';
  /** A top goal, goals side by side under it, and goals under each of those. */
  const fan = (kids: number, under: number): GoalNode[] => [
    { key: 'BCN-1', title, owner: 'Ada', parents: [] },
    ...Array.from({ length: kids }, (_, k): GoalNode[] => [
      { key: `BCN-${k + 2}`, title, owner: 'Ada', parents: [{ key: 'BCN-1', share: 1 / kids }] },
      ...Array.from({ length: under }, (_, u): GoalNode => ({ key: `BCN-${k + 2}${u}`, title, owner: 'Ada', parents: [{ key: `BCN-${k + 2}`, share: 0.5 }] })),
    ]).flat(),
  ];

  test('a page as narrow as a phone hangs every level it must and squeezes the titles, so the tree is no wider than the page', () => {
    const data = { goals: fan(3, 1) };
    const desk = layoutGoals(data);
    const phone = layoutGoals(data, { page: { w: 360 } });
    expect([desk.across, desk.width > 360, desk.density]).toEqual([3, true, 'roomy']);
    expect([phone.across, phone.width <= 360, phone.height > desk.height, phone.density]).toEqual([1, true, true, 'roomy']);
    // Every goal is still inside the picture, with its share before its owner so a name is what gets cut.
    for (const g of of(phone, 'goal')) expect(g.x >= 0 && g.x + g.w <= phone.width && g.y + g.h <= phone.height).toBe(true);
    expect(goalOf(phone, 'BCN-20').facts?.text.startsWith('BCN-20 · 50% share')).toBe(true);
    // The same page asked twice is the same picture, and a page with room changes nothing.
    expect(layoutGoals(data, { page: { w: 360 } })).toEqual(phone);
    expect(layoutGoals(data, { page: { w: G.page.w + G.pad * 2, h: G.page.h + G.pad * 2 } })).toEqual(desk);
  });

  test('a roomy tree too wide for a narrow page at its least title room draws at the regular sizes; one nothing fits keeps the least room and runs past the page', () => {
    const tight = layoutGoals({ goals: fan(3, 3) }, { page: { w: 300 } });
    expect([tight.density, tight.width <= 300]).toEqual(['regular', true]);
    const past = layoutGoals({ goals: fan(3, 3) }, { page: { w: 160 } });
    expect([past.density, past.width > 160]).toEqual(['regular', true]);
    expect(Math.round(goalOf(past, 'BCN-1').w)).toBe(Math.round(2 * G.density.regular.top + G.textGap + G.textMin));
  });
});

describe('trees of 3, 30, and 300 goals read well', () => {
  /** Each size, the density it draws at, and the least of its own size it keeps when fit to a page. */
  const sizes = [
    { count: 3, density: 'roomy', fit: 1 },
    { count: 30, density: 'regular', fit: 1 },
    { count: 300, density: 'dense', fit: 0.6 },
  ] as const;

  for (const { count, density, fit } of sizes) {
    test(`${count} goals`, () => {
      const data = goalForest(count);
      const l = layoutGoals(data);
      const goals = of(l, 'goal');
      const s = G.density[l.density];
      expect(data.goals).toHaveLength(count);
      expect(goals).toHaveLength(count);
      expect([densityOf(count), l.density]).toEqual([density, density]);
      // Every goal has a line from the goal it is part of, and no line to a goal twice.
      expect(of(l, 'branch')).toHaveLength(count - 1);
      // No goal sits on another, and every goal is inside the picture.
      const hits: string[] = [];
      for (let a = 0; a < goals.length; a++) for (let b = a + 1; b < goals.length; b++) if (rectsOverlap(goals[a]!, goals[b]!)) hits.push(`${goals[a]!.key} on ${goals[b]!.key}`);
      expect(hits).toEqual([]);
      for (const g of goals) expect(g.x >= 0 && g.y >= 0 && g.x + g.w <= l.width && g.y + g.h <= l.height).toBe(true);
      // Words stay in their own room: a title is wrapped or cut to it.
      for (const g of goals) for (const line of g.lines) expect(textWidth(line.text, s.title, g.top ? 'semibold' : 'medium')).toBeLessThanOrEqual(s.text + 0.5);
      // A hanging line turns in to the side of its own goal, level with its ring, and never runs under the goal above it.
      for (const b of of(l, 'branch').filter((x) => x.bend === 'hang')) {
        const to = goalOf(l, b.to);
        expect(b.y2).toBeCloseTo(to.cy);
        expect(b.x2).toBeLessThan(to.cx - to.r);
        expect(b.x1).toBeLessThan(b.x2);
      }
      // Fit to a page, the picture keeps enough of its size to read.
      expect(Math.min(1, G.page.w / l.width, G.page.h / l.height)).toBeGreaterThanOrEqual(fit);
    });
  }

  test('their placement is kept as goldens', () => {
    const file = goalGoldenPath(root);
    if (!existsSync(file)) throw new Error('no golden for the goal trees; run: bun run goldens');
    const golden = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
    for (const [name, data] of Object.entries(GOAL_GOLDENS)) if (goalSignature(layoutGoals(data())) !== golden[name]) throw new Error(`the goal tree ${name} changed; look at the picture, then run: bun run goldens`);
    expect(Object.keys(golden).sort()).toEqual(Object.keys(GOAL_GOLDENS).sort());
  });
});
