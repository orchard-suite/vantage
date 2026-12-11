/**
 * A goal's line of sight as its page draws it (VAN-2035): each line from
 * a goal at the top down to this goal, a row for each goal on the way,
 * and under each row the goals beside it. Words the browser cannot work
 * out come laid out here.
 */
import type { GoalSight, SightBeside, SightGoal, SightStep } from '../tracking/goal-sight.ts';
import { paceMark, type PaceMark } from '../tracking/goal-pace.ts';
import type { Parts } from '../tracking/goal-parts.ts';
import { itemUrl } from './work-views.ts';

/** The most lines a page draws; a goal that reaches the top more ways than this has the rest counted. */
export const LINES_MAX = 4;

/** One goal on a line: with no key, a goal in a protected area, counted and never named. */
export interface LineGoal {
  readonly key?: string;
  readonly title: string;
  /** Its page; absent for one the reader may not open. */
  readonly url?: string;
  readonly owner?: string;
  readonly state?: string;
  readonly parts?: Parts;
  readonly pace?: PaceMark;
  /** What it counts for in the goal above it, in words: "30% of DEPT-1". */
  readonly of?: string;
}

/** A row of a line: a goal, how deep it sits under the top, and the goals beside it under the goal above. */
export interface LineRow extends LineGoal {
  readonly depth: number;
  /** This is the goal the page is about. */
  readonly self?: true;
  readonly beside?: { readonly n: number; readonly rows: readonly LineGoal[] };
}

export interface LineModel {
  /** What the goal carries of each goal at the top, in words. */
  readonly carries: string;
  /** Each line, top first, this goal last. */
  readonly lines: readonly (readonly LineRow[])[];
  /** How many more lines reach the top, not drawn. */
  readonly more: number;
}

const HIDDEN = 'A goal in a protected area';
const share = (x: number): string => `${Math.round(x * 1000) / 10}%`;

function goalOf(g: SightGoal | undefined): LineGoal {
  if (!g) return { title: HIDDEN };
  const pace = paceMark(g);
  return {
    key: g.key,
    title: g.title,
    ...(g.closed ? {} : { url: itemUrl(g.workspace, g.key) }),
    ...(g.owner ? { owner: g.owner } : {}),
    state: g.state,
    parts: { ...(g.attributed !== undefined ? { attributed: g.attributed } : {}), attested: g.attested },
    ...(pace ? { pace } : {}),
  };
}

const besideOf = (b: SightBeside): LineGoal => ({ ...goalOf(b.goal), ...(b.share !== undefined ? { of: `share ${b.share}` } : {}) });

/** Every way from the goal up to a top, each as its steps from the top down. */
function paths(steps: readonly SightStep[]): SightStep[][] {
  return steps.flatMap((s) => (s.above.length ? paths(s.above).map((p) => [...p, s]) : [[s]]));
}

/** The line of sight laid out for the page; nothing for a goal that is part of no goal. */
export function lineModel(s: GoalSight, self: { readonly title: string; readonly parts: Parts; readonly pace?: PaceMark | undefined }): LineModel | undefined {
  if (!s.above.length) return undefined;
  const all = paths(s.above);
  const lines = all.slice(0, LINES_MAX).map((path) => {
    // A row below the top says what it counts for in the row above, and lists what sits beside it there.
    const under = (i: number): Pick<LineRow, 'of' | 'beside'> => {
      const up = path[i - 1];
      if (!up) return {};
      return { of: `${share(up.carries)} of ${up.goal?.key ?? 'it'}`, ...(up.beside.length ? { beside: { n: up.beside.length + up.more, rows: up.beside.map(besideOf) } } : {}) };
    };
    const rows: LineRow[] = path.map((step, i) => ({ ...goalOf(step.goal), depth: i, ...under(i) }));
    return [...rows, { key: s.key, title: self.title, parts: self.parts, ...(self.pace ? { pace: self.pace } : {}), depth: path.length, self: true as const, ...under(path.length) }];
  });
  const carries = s.tops.map((t) => `${share(t.carries)} of ${t.goal ? `${t.goal.key} ${t.goal.title}` : HIDDEN.toLowerCase()}`).join(', ');
  return { carries, lines, more: Math.max(0, all.length - LINES_MAX) };
}
