/**
 * How the one work list reads its page (VAN-5073), pure: the shape its view
 * is drawn in, its rows in their groups, what each group and each view
 * counts, and the filter's chips. Orchestrate's Work and a space's Work
 * both draw what this answers.
 */
import type { ViewDisplay } from '../../../../hub/src/prefs/display.ts';
import type { ParsedQuery } from '../../../../hub/src/tracking/query.ts';
import { APART, chipsIn, OPEN, orderIn, readQuery, viewNamed, VIEWS, withAdded, type Chip, type ShippedView } from '../../../../hub/src/web/orchestrate-filter.ts';
import type { OrchestratePage } from '../../../../hub/src/web/orchestrate-page-model.ts';
import type { WorkRow } from '../../../../hub/src/web/orchestrate-work-model.ts';
import { groupedBy, headOf, NONE_WORD, TURN_WORD, shapeOf, sorted, STAND_WORD, tallyOf, viewCounts, type GroupBy, type Head, type Knows, type Shape, type Stand, type Tally } from '../../../../hub/src/web/worklist-model.ts';
import { cap, dayText, lineOf, plansOf, queryOf, sizeWord, type InView, type Names } from '../orchestrate-model.ts';

/** A reader's own choices of how views are drawn, by the view's id. */
export type MineByView = Readonly<Record<string, ViewDisplay>>;

/** How the view in force is drawn: the address, then the reader's own choices, the space's, the order its query names, and its own. */
export function shapeAt(p: OrchestratePage, mine: MineByView = p.kept.mine): Shape {
  const { view, query } = queryOf(p);
  return shapeOf(view, p, mine[view], p.kept.shared[view], orderIn(query).sort);
}

const sameShape = (a: Pick<Shape, 'group' | 'sort' | 'turned'>, b: Pick<Shape, 'group' | 'sort' | 'turned'>): boolean => a.group === b.group && a.sort === b.sort && a.turned === b.turned;

/** Whether the page holds the first rows of this list as it is drawn: any other order or filter needs them all. */
export function opensWith(p: OrchestratePage, shape: Shape): boolean {
  const list = p.work?.rest?.list;
  return p.work?.rest === undefined || (list !== undefined && sameShape(list.shape, shape));
}

export interface ListGroup {
  readonly id: string;
  readonly head: Head;
  readonly rows: readonly WorkRow[];
}

export interface ListModel {
  readonly groups: readonly ListGroup[];
  readonly tally: Tally;
  /** The rows are still being read. */
  readonly reading: boolean;
}

/** What the names of a page say of a row, for its order and its group. */
export function knowsOf(p: OrchestratePage, n: Names): Knows {
  const starts = new Map((p.work?.starts ?? []).map((s, i) => [s.epic, i]));
  return {
    plan: (r) => plansOf(r as WorkRow, n)[0],
    name: (key) => n.epic.get(key) ?? n.plan[key]?.title ?? n.lane.get(key) ?? p.work?.sites[key]?.name,
    line: (r) => lineOf(r as WorkRow, n),
    ...(starts.size ? { starts: (epic) => starts.get(epic) } : {}),
  };
}

/** The rows in view in their groups. A page that opened on its first rows says each group's count from what it was sent. */
export function listOf(p: OrchestratePage, v: InView, n: Names, shape: Shape): ListModel {
  const first = p.work?.rest?.list;
  const part = p.work?.rest !== undefined;
  const reading = !p.work || (part && (!v.settled || !opensWith(p, shape)));
  if (reading) return { groups: [], tally: tallyOf([]), reading };
  const k = knowsOf(p, n);
  const groups = groupedBy(sorted(v.rows, shape, k), shape.group, k);
  const heads = new Map(part ? first?.heads.map((h) => [h.id, h]) : []);
  return {
    groups: groups.map((g) => ({ ...g, head: heads.get(g.id) ?? headOf(g.id, g.rows, shape.group === 'day') })),
    tally: part && first ? first.tally : tallyOf(v.rows),
    reading: !v.settled && !v.rows.length,
  };
}

/** How much each view holds, by its id: none where nobody counted. */
export function countsOf(p: OrchestratePage, today: string): Readonly<Record<string, number | undefined>> {
  const w = p.work;
  if (!w) return {};
  const saved = Object.fromEntries(p.saved.map((s) => [s.slug, s.count]));
  return { ...(w.rest ? w.rest.list?.counts : viewCounts(w.rows, p.program, today)), machines: w.machines, ...(w.everything === undefined ? {} : { all: w.everything }), ...saved };
}

/** The views at the left: a space's list has the reader's own work apart, which on Orchestrate is all of it. */
export const viewsIn = (p: OrchestratePage): readonly ShippedView[] => VIEWS.filter((x) => !x.space || p.of !== undefined);
export { APART };

/** The view's own query: what a person adds goes beside it. */
export const ownQuery = (p: OrchestratePage, view: string): string => viewNamed(view)?.query ?? p.saved.find((s) => s.slug === view)?.query ?? OPEN;

/** The query an address holds once a person added this to its view; none when they added nothing. */
export function queryWith(p: OrchestratePage, view: string, added: string | ParsedQuery): string | undefined {
  const q = typeof added === 'string' ? readQuery(added) : added;
  if (!q || (!q.clauses.length && !q.words.length && !q.any?.length)) return undefined;
  return withAdded(ownQuery(p, view), q);
}

/** What a person added to the view, as a query of its own. */
export function addedText(v: Pick<InView, 'added'>): string {
  return v.added ? withAdded('', v.added) : '';
}

/** The chips of a view's own query, where it stands first: they stay, and a press on one opens the picker. */
export const ownChips = (query: string): readonly Chip[] => [...chipsIn(query)].sort((a, b) => Number(b.field === 'state' || b.field === 'start') - Number(a.field === 'state' || a.field === 'start'));

/** The words a person looks for, apart from the clauses they picked. */
export const wordsIn = (v: Pick<InView, 'added'>): string => (v.added?.words ?? []).join(' ');

/** A name for a group of the rows, as its head reads it. */
export function groupName(p: OrchestratePage, n: Names, by: GroupBy, id: string, today: string): string {
  if (!id) return NONE_WORD[by] ?? 'None';
  switch (by) {
    case 'start':
      return STAND_WORD[id as Stand];
    case 'turn':
      return TURN_WORD[id as keyof typeof TURN_WORD];
    case 'epic':
      return n.epic.get(id) ?? id;
    case 'plan':
      return n.plan[id]?.title ?? id;
    case 'program':
      return n.lane.get(id) ?? id;
    case 'site':
      return p.work?.sites[id]?.name ?? id;
    case 'priority':
      return cap(id);
    case 'size':
      return sizeWord(id);
    case 'day':
      return dayName(id, today);
    default:
      return id;
  }
}

/** Today, Tue Dec 29. */
function dayName(day: string, today: string): string {
  const ago = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  const text = `${new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })} ${dayText(day, today)}`;
  return ago === 0 ? `Today, ${text}` : ago === 1 ? `Yesterday, ${text}` : text;
}
