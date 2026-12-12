/** Golden layout signatures: what the test compares and what the refresh script writes. */
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { GOALS_FIXTURE, goalForest } from './goals/fixture.ts';
import type { GoalTreeData, GoalTreeLayout } from './goals/types.ts';
import type { Layout } from './types.ts';

export const GOLDEN_SETS = ['shop/shop.vantage.yaml', 'harbor/harbor.vantage.yaml', 'requests/requests.vantage.yaml'] as const;

export function goldenPath(root: string, set: string): string {
  return join(root, 'packages', 'layout', 'goldens', `${set.split('/')[0]}.json`);
}

/** A short hash of every box rect and edge polyline, rounded to the pixel. */
export function signature(l: Layout): string {
  const r = (n: number): number => Math.round(n);
  const boxes = l.boxes.map((b) => `${b.id}:${r(b.x)},${r(b.y)},${r(b.w)},${r(b.h)}`).sort();
  const edges = l.edges.map((e) => `${e.id}:${e.points.map((p) => `${r(p.x)},${r(p.y)}`).join(';')}`).sort();
  return createHash('sha256').update(`${l.width}x${l.height}|${boxes.join('|')}|${edges.join('|')}`).digest('hex').slice(0, 16);
}

/** The goal trees whose placement is kept (VAN-5054): the fixture, and trees of three, thirty, and three hundred goals. */
export const GOAL_GOLDENS: Readonly<Record<string, () => GoalTreeData>> = { fixture: () => GOALS_FIXTURE, '3': () => goalForest(3), '30': () => goalForest(30), '300': () => goalForest(300) };

export const goalGoldenPath = (root: string): string => join(root, 'packages', 'layout', 'goldens', 'goals.json');

/** A short hash of every goal's card and ring and every branch's ends and width, rounded to the pixel. */
export function goalSignature(l: GoalTreeLayout): string {
  const r = (n: number): number => Math.round(n);
  const parts = l.marks.map((m) => (m.t === 'goal' ? `${m.key}:${r(m.x)},${r(m.y)},${r(m.w)},${r(m.h)},${r(m.cx)},${r(m.cy)},${r(m.r)}` : m.t === 'branch' ? `${m.from}>${m.to}:${m.bend}:${r(m.x1)},${r(m.y1)},${r(m.x2)},${r(m.y2)},${Math.round(m.w * 10)}` : m.t === 'head' ? `head:${r(m.y)}` : 'note'));
  return createHash('sha256').update(`${l.density}|${l.across}|${l.width}x${l.height}|${parts.sort().join('|')}`).digest('hex').slice(0, 16);
}
