/**
 * How the people of the Control room stand (VAN-5048): each once, in the
 * order of one column, or under their departments as the organization's
 * tree has them, or under every team they are in. Plain functions, so the
 * page and its text list the same people the same way.
 */
import { fails, sum, untold, used, type Shown } from './facts.ts';
import { NO_DEPARTMENT, NO_TEAM, type Across, type GroupBy } from './paths.ts';
import { readsOf, wrongness } from './reads-facts.ts';
import type { Apart, PaneModel, PanePerson } from './shape.ts';

/** The columns before the tools, by the word an address names each. */
export const FIXED = ['name', 'dept', 'used', 'spent', 'lost', 'failed', 'wrong', 'total', 'own', 'persona'] as const;
export type Fixed = (typeof FIXED)[number];
export const TOOL = 'tool:';
export const SPACE = 'space:';
export const DAY = 'day:';
export const SOURCE = 'source:';

export interface Sort {
  readonly by: string;
  readonly down: boolean;
}
const FIRST: Sort = { by: 'spent', down: true };
/** Over the Instructions columns, whoever something is wrong for comes first. */
const WORST: Sort = { by: 'wrong', down: true };
const firstOf = (across: Across | undefined): Sort => (across === 'reads' ? WORST : FIRST);
/** Words read best from A, and the last time from today; a number from its most. */
const UP: ReadonlySet<string> = new Set<Fixed>(['name', 'dept', 'used', 'persona']);
export const sortOf = (said: string | undefined, across?: Across): Sort => (said ? { by: said.replace(/^-/, ''), down: said.startsWith('-') } : firstOf(across));
/** What a press on a column's name asks for: that column, its better end first, then the other way round. */
export function pressed(now: Sort, by: string, across?: Across): string | undefined {
  const down = now.by === by ? !now.down : !UP.has(by);
  const first = firstOf(across);
  return by === first.by && down === first.down ? undefined : `${down ? '-' : ''}${by}`;
}

const NEVER = Number.MAX_SAFE_INTEGER;
const RANK = { owner: 3, edit: 2, read: 1 } as const;
const words = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

function valueOf(m: PaneModel, by: string): (p: PanePerson) => number | string {
  if (by === 'name') return (p) => p.name;
  if (by === 'dept') {
    const names = new Map(m.departments.map((d) => [d.id, d.name]));
    return (p) => names.get(p.depts[0] ?? '') ?? '\uffff';
  }
  if (by === 'used') return (p) => (p.left ? NEVER : (p.last ?? NEVER - 1));
  if (by === 'wrong') return (p) => wrongness(m, p);
  if (by === 'total') return (p) => readsOf(m, p)?.total ?? -1;
  if (by === 'own') return (p) => readsOf(m, p)?.own ?? -1;
  if (by === 'persona') return (p) => readsOf(m, p)?.persona ?? '\uffff';
  if (by.startsWith(SOURCE)) {
    const s = m.reads?.sources.find((x) => x.id === by.slice(SOURCE.length));
    return (p) => (readsOf(m, p)?.from.includes(s?.id ?? '') ? 2 : s?.miss.includes(p.id) ? 1 : 0);
  }
  if (by === 'lost') return untold;
  if (by === 'failed') return fails;
  if (by.startsWith(TOOL)) {
    const id = by.slice(TOOL.length);
    return (p) => (p.hold[id] ? (p.hold[id][0] ?? 0) + 1 : p.gaps.includes(id) ? 0 : -1);
  }
  if (by.startsWith(SPACE)) {
    const id = by.slice(SPACE.length);
    return (p) => (p.spaces[id] ? RANK[p.spaces[id]] : 0);
  }
  if (by.startsWith(DAY)) return (p) => p.spend[Number(by.slice(DAY.length))] ?? 0;
  return used;
}

/** The people in a column's order; who stands level goes by what they spent, how lately they used AI, and what they hold, so the rows with something to say come first. */
export function ordered(m: PaneModel, people: readonly PanePerson[], sort: Sort = FIRST): readonly PanePerson[] {
  const of = valueOf(m, sort.by);
  const way = sort.down ? -1 : 1;
  const level = sort.by === WORST.by ? (p: PanePerson): number => readsOf(m, p)?.total ?? 0 : used;
  const rows = people.map((p) => ({ p, v: of(p), spent: level(p), held: Object.keys(p.hold).length }));
  const by = (a: number | string, b: number | string): number => (typeof a === 'string' ? words(a, String(b)) : a - Number(b));
  return rows.sort((a, b) => by(a.v, b.v) * way || b.spent - a.spent || (a.p.last ?? NEVER) - (b.p.last ?? NEVER) || Number(!a.p.depts.length) - Number(!b.p.depts.length) || b.held - a.held || words(a.p.name, b.p.name)).map((r) => r.p);
}

/** A line of the grid: a person, and how deep the heading over them stands where there is one, or an app. */
export type Row = { readonly person: PanePerson; readonly under?: number } | { readonly app: Apart };
export interface Heading {
  readonly id: string;
  readonly name: string;
  /** Everybody under it, and under what is part of it. */
  readonly people: readonly PanePerson[];
}
export type Line = { readonly kind: 'group'; readonly key: string; readonly depth: number; readonly folded: boolean; readonly group: Heading } | { readonly kind: 'row'; readonly key: string; readonly depth: number; readonly row: Row };

/** Every heading somebody stands under, as the tree reads, with whom it lists itself. */
export function headings({ m, people }: Pick<Shown, 'm' | 'people'>, by: GroupBy): readonly (Heading & { readonly depth: number; readonly own: readonly PanePerson[]; readonly over: readonly string[] })[] {
  if (by === 'team')
    return m.teams.flatMap((t) => {
      const own = people.filter((p) => (t.id === NO_TEAM ? !p.teams.length : p.teams.includes(t.id)));
      return own.length ? [{ id: t.id, name: t.name, people: own, own, depth: 0, over: [] }] : [];
    });
  const over = new Map<string, readonly string[]>();
  for (const d of m.departments) over.set(d.id, d.parent === undefined ? [] : [...(over.get(d.parent) ?? []), d.parent]);
  const none = people.filter((p) => !p.depts.length);
  return [
    ...m.departments.flatMap((d) => {
      const all = people.filter((p) => p.depts.includes(d.id));
      return all.length ? [{ id: d.id, name: d.name, people: all, own: all.filter((p) => p.depts[0] === d.id), depth: over.get(d.id)!.length, over: over.get(d.id)! }] : [];
    }),
    ...(none.length ? [{ id: NO_DEPARTMENT, name: 'No department', people: none, own: none, depth: 0, over: [] }] : []),
  ];
}

/** The page's lines, top to bottom: the people, under their headings where there are any, then the money no person stands for. */
export function linesOf(x: Shown, by: GroupBy | undefined, sort: Sort, folded: ReadonlySet<string>): readonly Line[] {
  const rows = (people: readonly PanePerson[], id: string, under?: number): Line[] => ordered(x.m, people, sort).map((person) => ({ kind: 'row', key: `${id}:${person.id}`, depth: under === undefined ? 0 : under + 1, row: { person, ...(under === undefined ? {} : { under }) } }));
  const apps = [...x.apart].sort((a, b) => sum(b.spend) - sum(a.spend)).map((app): Line => ({ kind: 'row', key: `app:${app.name}`, depth: 0, row: { app } }));
  if (!by) return [...rows(x.people, ''), ...apps];
  return [
    ...headings(x, by).flatMap(({ own, over, depth, ...group }): Line[] =>
      over.some((id) => folded.has(id)) ? [] : [{ kind: 'group', key: `group:${group.id}`, depth, folded: folded.has(group.id), group }, ...(folded.has(group.id) ? [] : rows(own, group.id, depth))],
    ),
    ...apps,
  ];
}
