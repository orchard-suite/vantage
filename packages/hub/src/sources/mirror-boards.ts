/**
 * A tracker's boards as shared views of the mirror kind's board (VAN-3101).
 * Each board's columns fold the kind's states as the board folds its
 * statuses, with its column limits; a state no column holds sits in one
 * more column at the end, since a view never hides a state. Its filter is
 * the view's query when it translates (`jql.ts`). A filter that shows other
 * projects too is translated once for each that a mirror here holds, and
 * the view shows their items beside the kind's own (`mirror-span.ts`). What
 * of a filter does not come across is said twice: on the view, where the
 * team looks, and in the mirror's lines. A board whose filter does not
 * translate shows every item of the kind; one that holds none of them makes
 * no view here. A board whose filter is only one person's items brings
 * nothing when another board folds the states the same way: Mine shows each
 * person their own on every view. When every board of one fold is one
 * person's, one view stands for them all, named for the project. The views
 * the mirror made are its own (made by its connector) and are replaced on
 * every read; a view a person made stays.
 */
import type { SetupBoard, TrackerSetup } from '@vantage/connectors';
import { BOARD_VIEWS_MAX, BoardViewSchema, columnsProblem, OFF_BOARD, VIEW_NOTE_MAX, viewIdOf, type BoardView, type ViewColumn, type ViewSpan } from '../prefs/board-views.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { jqlQuery, type JqlQuery } from './jql.ts';
import type { Sibling, SpanPlace } from './mirror-span.ts';
import type { Workflow } from './mirror-workflow.ts';

const NAME_MAX = 40;

/** What became of one board of the tracker, for the move report. */
export interface BoardOutcome {
  readonly name: string;
  readonly answer: 'comes across' | 'comes across in part' | 'no answer yet';
  readonly says: string;
}

/** What a view leaves out of its board: said on the view, and in the mirror's lines. */
interface Said {
  readonly note: string;
  readonly line: string;
}

/** What a board is called where the team reads of it: a service desk's queue comes as one. */
const word = (b: SetupBoard): 'queue' | 'board' => (b.type === 'queue' ? 'queue' : 'board');

interface Wanted {
  readonly board: SetupBoard;
  readonly columns: readonly ViewColumn[];
  readonly span: ViewSpan | undefined;
  readonly q: JqlQuery | undefined;
  readonly said: Said | undefined;
}

/** Where a mirror's boards are read: its own type and the project's other ones, and the other projects of the site. */
export interface BoardsAt {
  readonly own: SpanPlace;
  /** The mirror's other types: a board that spans projects shows them too, as it shows every type of the others. */
  readonly kin: readonly SpanPlace[];
  readonly siblings: readonly Sibling[];
}

interface Part {
  readonly place: SpanPlace;
  readonly query: string;
}

/** What a filter shows of the site's other projects, and what of them it does not. */
function reach(filter: string, others: readonly string[], at: BoardsAt): { parts: Part[]; missing: string[] } {
  const parts: Part[] = [];
  const missing: string[] = [];
  const read = (place: SpanPlace, whose: string): void => {
    const q = jqlQuery(filter, place.at);
    if ('query' in q) {
      parts.push({ place, query: q.query });
      for (const x of q.partly ?? []) missing.push(`${x} (${whose})`);
    } else if (!q.never) missing.push(`${whose}, as ${q.problem}`);
  };
  for (const s of at.siblings) {
    if (s.places.length) for (const place of s.places) read(place, s.project);
    else if (others.some((o) => s.names.has(o.toLowerCase()))) missing.push(`${s.project}, whose workflow its mirror has not read yet`);
  }
  const absent = others.filter((o) => !at.siblings.some((s) => s.names.has(o.toLowerCase())));
  if (absent.length) missing.push(`${absent.join(', ')}, which no space here mirrors`);
  if (parts.length) for (const place of at.kin) read(place, place.kind);
  return { parts, missing: [...new Set(missing)] };
}

/** The board's columns over the kind's states, none when the board holds none of them, and over the other types' states where it spans them. */
function columnsOf(board: SetupBoard, w: Workflow, parts: readonly Part[]): { columns: ViewColumn[]; span: ViewSpan | undefined } {
  /** Each column's states of one type; a state sits in the first column that holds it. */
  const fold = (stateOf: ReadonlyMap<string, string>): string[][] => {
    const seen = new Set<string>();
    return board.columns.map((c) => {
      const states = [...new Set(c.statuses.flatMap((id) => stateOf.get(id) ?? []))].filter((s) => !seen.has(s));
      for (const s of states) seen.add(s);
      return states;
    });
  };
  const own = fold(w.stateOf);
  if (!own.some((s) => s.length)) return { columns: [], span: undefined };
  // A type none of whose statuses the board has a column for shows no card on it.
  const others = parts.map((p) => ({ p, states: fold(p.place.stateOf) })).filter((x) => x.states.some((s) => s.length));
  const names: string[] = [];
  const named = board.columns.map((c, i) => {
    if (!own[i]!.length && !others.some((x) => x.states[i]!.length)) return undefined;
    const name = names.includes(c.name.slice(0, NAME_MAX)) ? `${c.name.slice(0, NAME_MAX - 3)} ${names.length + 1}` : c.name.slice(0, NAME_MAX);
    names.push(name);
    return { name, ...(c.max !== undefined ? { limit: c.max } : {}) };
  });
  const columns: ViewColumn[] = named.flatMap((c, i) => (c && own[i]!.length ? [{ name: c.name, states: own[i]!, ...(c.limit !== undefined ? { limit: c.limit } : {}) }] : []));
  const held = new Set(own.flat());
  const off = w.states.map((s) => s.id).filter((s) => !held.has(s));
  if (off.length) columns.push({ name: OFF_BOARD, states: off });
  if (!others.length) return { columns, span: undefined };
  return {
    columns,
    span: {
      columns: named.filter((c) => c !== undefined),
      parts: others.map((x) => ({ kind: x.p.place.kind, ...(x.p.query ? { query: x.p.query } : {}), columns: Object.fromEntries(named.flatMap((c, i) => (c && x.states[i]!.length ? [[c.name, x.states[i]!] as const] : []))) })),
    },
  };
}

/** One board as the kind would show it: its columns, what it reaches, and what does not come across. */
function wanted(board: SetupBoard, w: Workflow, at: BoardsAt): Wanted {
  const q = board.filter !== undefined ? jqlQuery(board.filter, at.own.at) : undefined;
  const why = board.unread ?? (q && 'problem' in q ? q.problem : undefined);
  if (why !== undefined) return { board, ...columnsOf(board, w, []), q, said: { note: `This view shows every item, as the ${word(board)}'s own filter did not come across: ${why}.`, line: `${board.unread ?? `its filter does not come across, as ${why}`}; its view shows every item` } };
  if (!q || !('query' in q)) return { board, ...columnsOf(board, w, []), q, said: undefined };
  const { parts, missing } = reach(board.filter!, q.others, at);
  const left = [...new Set([...(q.partly ?? []), ...missing])].join('; ');
  return { board, ...columnsOf(board, w, parts), q, said: left ? { note: `The tracker's ${word(board)} also shows ${left}.`, line: `its filter also shows ${left}` } : undefined };
}

/** A queue that shows one person's work is a saved view all the same. */
const personal = (x: Wanted): boolean => word(x.board) === 'board' && x.q !== undefined && 'query' in x.q && x.q.person;
const queryOf = (x: Wanted): string | undefined => (x.q && 'query' in x.q ? x.q.query : undefined);
const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 3)}...` : text);

/** The views the boards make for one kind, a line for each thing about them that did not come across, and what became of each board that shows the kind, by its id. */
export function boardViews(setup: TrackerSetup, kind: KindRow, w: Workflow, at: BoardsAt, by: string, today: string, before: readonly BoardView[]): { views: BoardView[]; lines: string[]; boards: Map<string, BoardOutcome> } {
  const boards = new Map<string, BoardOutcome>();
  const became = (b: SetupBoard, answer: BoardOutcome['answer'], says: string): void => void boards.set(b.id, { name: b.name, answer, says });
  const lines: string[] = [];
  const groups = new Map<string, Wanted[]>();
  for (const board of setup.boards) {
    const x = wanted(board, w, at);
    if (!x.columns.length) continue;
    if (x.q && 'problem' in x.q && x.q.never) {
      lines.push(`${word(board)} ${board.name}: makes no view of ${kind.address}, as ${x.q.problem}`);
      continue;
    }
    const fold = JSON.stringify([x.columns.map((c) => c.states), x.span?.columns.map((c) => c.name), x.span?.parts.map((p) => [p.kind, p.columns])]);
    groups.set(fold, [...(groups.get(fold) ?? []), x]);
  }
  const chosen: { name: string; w: Wanted; query: string | undefined; everyone?: true }[] = [];
  for (const group of groups.values()) {
    const kept = group.filter((x) => !personal(x));
    const mine = group.filter(personal);
    if (kept.length) {
      for (const x of kept) chosen.push({ name: x.board.name, w: x, query: queryOf(x) });
    } else if (group.length === 1) {
      // One person's board that folds the states its own way is a view of its own, with its person.
      const x = group[0]!;
      chosen.push({ name: x.board.name, w: x, query: queryOf(x) });
      mine.length = 0;
    } else chosen.push({ name: `${at.own.at.project} board`, w: group[0]!, query: undefined, everyone: true });
    for (const x of mine) {
      lines.push(`${word(x.board)} ${x.board.name}: shows one person's items, which Mine shows on every view`);
      became(x.board, 'comes across', 'Shows one person their own work, which Mine does on every view.');
    }
  }
  for (const c of chosen) {
    if (c.w.said) lines.push(`${word(c.w.board)} ${c.w.board.name}: ${c.w.said.line}`);
    // A view that stands for boards of one person each has none of their filters: Mine is each one's.
    if (!boards.has(c.w.board.id)) became(c.w.board, c.w.said ? 'comes across in part' : 'comes across', word(c.w.board) === 'queue' ? `Is a saved view of the desk${c.w.said ? `. ${c.w.said.note}` : ', with its filter.'}` : c.w.said ? `Is a shared view with its columns. ${c.w.said.note}` : 'Is a shared view with its columns, limits, and filter.');
  }
  const mineBefore = new Map(before.filter((v) => v.by === by).map((v) => [v.id, v]));
  const taken = new Set(before.filter((v) => v.by !== by).map((v) => v.id));
  const views: BoardView[] = [];
  const room = BOARD_VIEWS_MAX - before.filter((v) => v.by !== by).length;
  for (const c of chosen) {
    const base = viewIdOf(c.name);
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base.slice(0, 36)}-${n}`;
    taken.add(id);
    const had = mineBefore.get(id);
    // A view that stands for boards of one person each keeps none of their people.
    const span = c.w.span && c.everyone ? { ...c.w.span, parts: c.w.span.parts.map(({ query: _, ...p }) => p) } : c.w.span;
    const view = BoardViewSchema.safeParse({ id, name: c.name.slice(0, 60), ...(c.query ? { query: c.query } : {}), columns: c.w.columns, ...(span ? { span } : {}), ...(c.w.said ? { note: cut(c.w.said.note, VIEW_NOTE_MAX) } : {}), by, made: had?.made ?? today, ...(had?.opened ? { opened: had.opened } : {}) });
    const problem = view.success ? columnsProblem(kind.definition, view.data.columns) : view.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    if (problem || !view.success) {
      lines.push(`${word(c.w.board)} ${c.w.board.name}: makes no view, as ${problem}`);
      became(c.w.board, 'no answer yet', `It makes no view here, as ${problem}.`);
      continue;
    }
    if (views.length >= room) {
      lines.push(`${word(c.w.board)} ${c.w.board.name}: makes no view, as a kind keeps at most ${BOARD_VIEWS_MAX}`);
      became(c.w.board, 'no answer yet', `A kind keeps at most ${BOARD_VIEWS_MAX} saved views, and the ones before it filled them.`);
      continue;
    }
    views.push(view.data);
  }
  return { views, lines, boards };
}

const WORST: readonly BoardOutcome['answer'][] = ['no answer yet', 'comes across in part', 'comes across'];

/** Every board once, with the least any kind it shows made of it; one that shows none of the kinds has no answer. */
export function boardOutcomes(boards: readonly SetupBoard[], byKind: readonly ReadonlyMap<string, BoardOutcome>[]): BoardOutcome[] {
  return boards.map((b) => {
    const each = byKind.flatMap((k) => k.get(b.id) ?? []);
    return each.sort((x, y) => WORST.indexOf(x.answer) - WORST.indexOf(y.answer))[0] ?? { name: b.name, answer: 'no answer yet', says: "It shows none of this copy's work." };
  });
}

/** The board's views with the mirror's own replaced by these, a person's kept, at most as many as a board keeps. */
export function mergedViews(before: readonly BoardView[], by: string, made: readonly BoardView[]): BoardView[] {
  return [...before.filter((v) => v.by !== by), ...made].slice(0, BOARD_VIEWS_MAX);
}
