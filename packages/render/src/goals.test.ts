import { describe, expect, test } from 'bun:test';
import { GOALS_FIXTURE, goalForest, layoutGoals } from '@vantage/layout';
import { drawGoals, goalsPicture } from './goals.ts';
import { THEMES, type ThemeName } from './theme.ts';

/** One goal's group in the SVG. */
const goal = (svg: string, key: string): string => new RegExp(`<g class="v-gl-goal" data-id="${key}"[^>]*>.*?</g>`).exec(svg)![0];

describe('a goal tree drawn', () => {
  const svg = drawGoals(layoutGoals(GOALS_FIXTURE), 'light');

  test('each goal is a ring in two shades of the one accent, with a tick at its pace and a mark for its confidence', () => {
    const g = goal(svg, 'BCN-46');
    const arcs = [...g.matchAll(/<circle[^>]*stroke-dasharray[^>]*>/g)].map((m) => m[0]);
    expect(arcs).toHaveLength(2);
    expect(arcs.every((a) => a.includes(`stroke="${THEMES.light.accent}"`))).toBe(true);
    // What work brought is solid, and what the owner attested is the lighter shade after it.
    expect(arcs.map((a) => a.includes('opacity='))).toEqual([false, true]);
    expect(g).toMatch(/<line[^>]*stroke="[^"]+" stroke-width="1.8"/);
    expect(g).toContain('data-confidence="high"');
    expect(g).toContain(`fill="${THEMES.light.families.emerald.stroke}"`);
    // A goal behind its pace takes red for its tick and its number, and low confidence a red mark.
    const behind = goal(svg, 'BCN-49');
    expect(behind).toContain('data-behind="true"');
    expect(behind.split(THEMES.light.families.red.stroke).length - 1).toBe(3);
    // A goal not measured yet has an empty ring.
    expect(goal(svg, 'BCN-52')).not.toContain('stroke-dasharray');
  });

  test('a goal drawn once has a line to each goal it is part of, the further ones dashed', () => {
    expect(svg.split('data-id="PAY-4"').length - 1).toBe(1);
    const lines = [...svg.matchAll(/<path class="v-gl-branch"[^>]*data-to="PAY-4"[^>]*>/g)].map((m) => m[0]);
    expect(lines.map((p) => [/data-from="([^"]+)"/.exec(p)![1], p.includes('stroke-dasharray')])).toEqual([['TGL-1', false], ['TGL-2', true]]);
  });

  test('a goal above the cut is quiet, a goal opens its page, and the lines sit under the goals', () => {
    expect(goal(svg, 'AGL-1')).toContain('opacity="0.55"');
    expect(goal(svg, 'BCN-50')).toContain('<a href="/w/shop/work/BCN-50" target="_top">');
    expect(svg.lastIndexOf('v-gl-branch')).toBeLessThan(svg.indexOf('v-gl-goal'));
    expect(svg).toContain('Part of nothing');
  });

  test('every theme draws it, and a page mounts it with a box for each goal', () => {
    for (const name of Object.keys(THEMES) as ThemeName[]) expect(drawGoals(layoutGoals(goalForest(30)), name)).toContain(`data-theme="${name}"`);
    const pic = goalsPicture(GOALS_FIXTURE, 'dark');
    expect(pic.boxes.map((b) => b.id)).toContain('PAY-4');
    expect(pic.svg).not.toContain('<rect width="100%"');
  });
});
