/**
 * How Orchestrate opens fast over a great deal of open work (VAN-3180): the
 * page sends what waits on the reader and the first screens of the list,
 * and counts the rest by tile, so the map draws whole from counts. Every
 * other row comes in one read of its own (GET /orchestrate/work) once the
 * reader touches the page. A page with less open work than REST_FROM sends
 * every row and none of this. Pure, so the app draws a tile the same from
 * its counts as from its rows.
 */
import { resting, rowsIn, type Narrow } from './orchestrate-filter.ts';
import type { CountedRow, OrchestrateWork, WorkSum, WorkTile } from './orchestrate-work-model.ts';
import { firstOf, tallyOf, viewCounts, type Shape } from './worklist-model.ts';

/** Open items a page holds before it stops sending each one, and the rows of the list it sends then. */
export const REST_FROM = 2000;
export const FIRST_ROWS = 400;

/** What the map draws of the rows in view: open work alone, never a request or what is out of the way. */
export const onMap = <R extends CountedRow>(rows: readonly R[]): readonly R[] => rows.filter((r) => !r.request && !r.off && !r.closed && !r.epicItself && r.state !== 'aside');

export function sumUp(rows: readonly CountedRow[]): WorkSum {
  const s = { open: rows.length, you: 0, building: 0, rest: 0, stopped: 0, waiting: 0, snags: 0, planned: 0, plans: {} as Record<string, number> };
  for (const r of rows) {
    if (r.state === 'you') s.you++;
    else if (r.state === 'building') s.building++;
    else if (r.state === 'waiting') s.waiting++;
    if (resting(r)) s.rest++;
    if (resting(r) || (r.state === 'you' && r.started)) s.stopped++;
    s.snags += r.snags ?? 0;
    if (!r.plan) continue;
    s.plans[r.plan] = (s.plans[r.plan] ?? 0) + 1;
    if (r.state !== 'building') s.planned++;
  }
  return s;
}

/** Two counts as one. */
export function plus(a: WorkSum, b: WorkSum): WorkSum {
  const plans = { ...a.plans };
  for (const [k, n] of Object.entries(b.plans)) plans[k] = (plans[k] ?? 0) + n;
  return { open: a.open + b.open, you: a.you + b.you, building: a.building + b.building, rest: a.rest + b.rest, stopped: a.stopped + b.stopped, waiting: a.waiting + b.waiting, snags: a.snags + b.snags, planned: a.planned + b.planned, plans };
}

/** The map's rows by the epic they are in and the place each falls in: an epic that spans places is one of these in each. */
export function tilesIn<R extends CountedRow>(rows: readonly R[]): readonly (WorkTile & { readonly rows: readonly R[] })[] {
  const by = new Map<string, { epic?: string; lane?: string; rows: R[] }>();
  for (const r of onMap(rows)) {
    const id = `${r.lane ?? ''}\n${r.epic ?? ''}`;
    (by.get(id) ?? by.set(id, { ...(r.epic ? { epic: r.epic } : {}), ...(r.lane ? { lane: r.lane } : {}), rows: [] }).get(id)!).rows.push(r);
  }
  return [...by.values()].map((t) => ({ ...t, sum: sumUp(t.rows) }));
}

/** The rows a page over much open work opens with, and the rest of them as counts. `shape` is how its list is drawn, where it draws one. */
export function restOf<R extends CountedRow>(rows: readonly R[], at: Narrow & { readonly shape?: Pick<Shape, 'group' | 'sort' | 'turned'> }, keys: ReadonlySet<string> | undefined, today: string, stamp: string): { readonly rows: readonly R[]; readonly rest: NonNullable<OrchestrateWork['rest']> } {
  const { shape, ...narrow } = at;
  const seen = rowsIn(rows, narrow, keys, today);
  const first = shape ? firstOf(seen, shape, FIRST_ROWS) : undefined;
  const sent = new Set<R>([...rows.filter((r) => r.state === 'you' || r.off), ...(first?.rows ?? [])]);
  return {
    rows: rows.filter((r) => sent.has(r)),
    rest: {
      ...narrow,
      stamp,
      n: seen.length,
      tiles: tilesIn(seen).map(({ rows: _rows, ...t }) => t),
      ...(shape && first ? { list: { shape: { group: shape.group, sort: shape.sort, turned: shape.turned }, heads: first.heads, tally: tallyOf(seen), counts: viewCounts(rows, at.program, today) } } : {}),
    },
  };
}
