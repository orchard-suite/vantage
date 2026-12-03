/**
 * A tracker's boards as shared views of the mirror kind's board (VAN-3101).
 * Each board's columns fold the kind's states as the board folds its
 * statuses, with its column limits; a state no column holds sits in one
 * more column at the end, since a view never hides a state. Its filter is
 * the view's query when it translates (`jql.ts`); when it does not, the
 * view shows every item and the mirror says why. A board whose filter is
 * only one person's items brings nothing when another board folds the
 * states the same way: Mine shows each person their own on every view.
 * When every board of one fold is one person's, one view stands for them
 * all, named for the project. The views the mirror made are its own (made
 * by its connector) and are replaced on every read; a view a person made
 * stays.
 */
import type { SetupBoard, TrackerSetup } from '@vantage/connectors';
import { BOARD_VIEWS_MAX, BoardViewSchema, columnsProblem, viewIdOf, type BoardView, type ViewColumn } from '../prefs/board-views.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { jqlQuery, type JqlPlace, type JqlQuery } from './jql.ts';
import type { Workflow } from './mirror-workflow.ts';

/** The column that holds the states a board shows in none of its own. */
export const OFF_BOARD = 'Not on the board';

const NAME_MAX = 40;

interface Wanted {
  readonly board: SetupBoard;
  readonly columns: readonly ViewColumn[];
  readonly fold: string;
  readonly q: JqlQuery | undefined;
}

/** The board's columns over the kind's states; none when the board holds none of them. */
function columnsOf(board: SetupBoard, w: Workflow): ViewColumn[] {
  const seen = new Set<string>();
  const out: ViewColumn[] = [];
  for (const c of board.columns) {
    const states = c.statuses.map((id) => w.stateOf.get(id)).filter((s): s is string => s !== undefined && !seen.has(s));
    if (!states.length) continue;
    for (const s of states) seen.add(s);
    const name = out.some((x) => x.name === c.name.slice(0, NAME_MAX)) ? `${c.name.slice(0, NAME_MAX - 3)} ${out.length + 1}` : c.name.slice(0, NAME_MAX);
    out.push({ name, states: [...new Set(states)], ...(c.max !== undefined ? { limit: c.max } : {}) });
  }
  if (!out.length) return [];
  const off = w.states.map((s) => s.id).filter((s) => !seen.has(s));
  if (off.length) out.push({ name: OFF_BOARD, states: off });
  return out;
}

const personal = (x: Wanted): boolean => x.q !== undefined && 'query' in x.q && x.q.person;

/** The views the boards make for one kind, and a line for each thing about them that did not come across. */
export function boardViews(setup: TrackerSetup, kind: KindRow, w: Workflow, at: JqlPlace, by: string, today: string, before: readonly BoardView[]): { views: BoardView[]; lines: string[] } {
  const lines: string[] = [];
  const groups = new Map<string, Wanted[]>();
  for (const board of setup.boards) {
    const columns = columnsOf(board, w);
    if (!columns.length) continue;
    const fold = JSON.stringify(columns.map((c) => c.states));
    const q = board.filter !== undefined ? jqlQuery(board.filter, at) : undefined;
    groups.set(fold, [...(groups.get(fold) ?? []), { board, columns, fold, q }]);
  }
  const chosen: { name: string; w: Wanted; query: string | undefined }[] = [];
  for (const group of groups.values()) {
    const kept = group.filter((x) => !personal(x));
    const mine = group.filter(personal);
    if (kept.length) {
      for (const x of kept) chosen.push({ name: x.board.name, w: x, query: x.q && 'query' in x.q ? x.q.query : undefined });
    } else if (group.length === 1) {
      // One person's board that folds the states its own way is a view of its own, with its person.
      const x = group[0]!;
      chosen.push({ name: x.board.name, w: x, query: x.q && 'query' in x.q ? x.q.query : undefined });
      mine.length = 0;
    } else chosen.push({ name: `${at.project} board`, w: group[0]!, query: undefined });
    for (const x of mine) lines.push(`board ${x.board.name}: shows one person's items, which Mine shows on every view`);
  }
  for (const c of chosen) {
    if (c.w.board.unread) lines.push(`board ${c.w.board.name}: ${c.w.board.unread}; its view shows every item`);
    else if (c.w.q && 'problem' in c.w.q) lines.push(`board ${c.w.board.name}: its filter does not come across, as ${c.w.q.problem}; its view shows every item`);
    else if (c.w.q && c.query !== undefined && c.w.q.others.length) lines.push(`board ${c.w.board.name}: its view shows ${at.project}'s part; its filter also shows ${c.w.q.others.join(', ')}, which this mirror does not hold`);
  }
  const mineBefore = new Map(before.filter((v) => v.by === by).map((v) => [v.id, v]));
  const taken = new Set(before.filter((v) => v.by !== by).map((v) => v.id));
  const views: BoardView[] = [];
  for (const c of chosen) {
    const base = viewIdOf(c.name);
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base.slice(0, 36)}-${n}`;
    taken.add(id);
    const had = mineBefore.get(id);
    const view = BoardViewSchema.safeParse({ id, name: c.name.slice(0, 60), ...(c.query ? { query: c.query } : {}), columns: c.w.columns, by, made: had?.made ?? today, ...(had?.opened ? { opened: had.opened } : {}) });
    const problem = view.success ? columnsProblem(kind.definition, view.data.columns) : view.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    if (problem || !view.success) {
      lines.push(`board ${c.w.board.name}: makes no view, as ${problem}`);
      continue;
    }
    views.push(view.data);
  }
  return { views, lines };
}

/** The board's views with the mirror's own replaced by these, a person's kept, at most as many as a board keeps. */
export function mergedViews(before: readonly BoardView[], by: string, made: readonly BoardView[]): BoardView[] {
  return [...before.filter((v) => v.by !== by), ...made].slice(0, BOARD_VIEWS_MAX);
}
