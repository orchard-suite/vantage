/** The rows of the plan around an epic: the areas of the product its columns change, its own first, then the parts nobody placed, then other programs. */
import { isRun, keysOf, type Column } from './columns.ts';
import type { Plan, Square } from './plan.ts';

export const NO_AREA = 'No area yet';
/** Past this many areas, the smallest share one row. */
const AREAS = 9;

export interface LaneRow {
  readonly name: string;
  /** The epic in view changes this area. */
  readonly own?: boolean;
  /** It holds the parts of other programs, which have areas of their own. */
  readonly away: boolean;
  readonly holds: (s: Square) => boolean;
}

export function lanesOf(p: Plan, columns: readonly Column[], near: boolean): LaneRow[] {
  const all = columns.flatMap(keysOf);
  const counted = (near ? columns.flatMap((c) => (isRun(c) ? [] : [c.k])) : all).filter((k) => !p.away(k));
  const count = new Map<string, number>();
  for (const k of counted) for (const s of p.parts(k)) count.set(s.area, (count.get(s.area) ?? 0) + 1);
  const mine = p.areasOf([p.here]);
  let areas = [...count.keys()].filter(Boolean).sort((a, b) => Number(mine.has(b)) - Number(mine.has(a)) || count.get(b)! - count.get(a)!);
  let rest: string[] = [];
  if (areas.length > AREAS) {
    const keep = Math.max(AREAS - 2, areas.filter((a) => mine.has(a)).length);
    rest = areas.slice(keep);
    areas = areas.slice(0, keep);
  }
  const home = (s: Square): boolean => !p.away(s.epic);
  const rows: LaneRow[] = areas.map((a) => ({ name: a, own: mine.has(a), away: false, holds: (s) => home(s) && s.area === a }));
  if (rest.length) rows.push({ name: `${rest.length} more areas`, away: false, holds: (s) => home(s) && rest.includes(s.area) });
  if (count.get('')) rows.push({ name: rows.length ? NO_AREA : 'Parts', away: false, holds: (s) => home(s) && !s.area });
  if (all.some((k) => p.away(k))) rows.push({ name: 'Other programs', away: true, holds: (s) => p.away(s.epic) });
  return rows;
}
