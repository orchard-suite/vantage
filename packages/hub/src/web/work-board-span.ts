/**
 * A board view that shows other kinds beside its own (VAN-3101): a
 * tracker's board that spans projects, each a kind of its own space here.
 * Each column is read as one, whichever kinds fill it, so it holds its
 * first cards in the board's own order; each kind answers for its own
 * slice, and the reader sees only the items they may. A state no column
 * of the board names sits in the last one, since a view never hides a
 * state. A card dropped on a column moves to that column's first state of
 * its own kind.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { DONE_WINDOW, OFF_BOARD, type BoardView } from '../prefs/board-views.ts';
import { reachOf } from '../tracking/access.ts';
import { kindNamed, type KindRow } from '../tracking/kinds.ts';
import { compileQuery } from '../tracking/query-compile.ts';
import type { FindQuery } from '../tracking/where.ts';
import { moveDrop, type Group, type Grouping, type ListSource, type Mark } from './list/model.ts';

/** One kind's place in one column: its states there, in the board's order. */
interface Held {
  readonly kind: KindRow;
  readonly states: readonly string[];
}

export interface SpanColumn {
  readonly id: string;
  readonly name: string;
  readonly limit?: number | undefined;
  readonly held: readonly Held[];
  /** The column's cards: each kind's states in it, by that kind's slice, its done states by the view's done query. */
  readonly find: FindQuery;
}

export interface BoardSpan {
  /** Every kind the board shows, its own first. */
  readonly kinds: readonly KindRow[];
  /** Everything the board shows, whatever column holds it. */
  readonly find: FindQuery;
  readonly columns: readonly SpanColumn[];
  /** Why a part of the board shows nothing, when its query does not run for this reader. */
  readonly problem?: string;
}

const EVERY = (find: FindQuery): readonly FindQuery[] => (Object.keys(find).length ? [{ not: [find] }] : []);

/** One kind's items within these conditions, each held as `not (not this)`, so none overwrites another's fields. */
const slice = (kind: KindRow, states: readonly string[] | undefined, ...finds: readonly FindQuery[]): FindQuery => {
  const not = finds.flatMap(EVERY);
  return { kinds: [kind.address], ...(states ? { states } : {}), ...(not.length ? { not } : {}) };
};

/** Any of these slices, the kinds named once more at the top so the items are read by their kind's index. */
const union = (slices: readonly FindQuery[]): FindQuery => ({ kinds: [...new Set(slices.flatMap((s) => s.kinds ?? []))], any: slices });

/** The open view's kinds, columns, and slices; undefined for a view of its own kind alone. */
export async function boardSpan(ctx: AppContext, p: Principal, current: KindRow | undefined, view: BoardView | undefined): Promise<BoardSpan | undefined> {
  if (!current || !view?.span) return undefined;
  const reach = await reachOf(ctx, p);
  let problem: string | undefined;
  const compiled = async (query: string | undefined): Promise<FindQuery | undefined> => {
    if (!query) return {};
    try {
      return (await compileQuery(ctx, p, reach, query)).find;
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      problem ??= err.message;
      return undefined;
    }
  };
  const own = Object.fromEntries((view.columns ?? []).map((c) => [c.name, c.states]));
  const others = await Promise.all(view.span.parts.map(async (x) => ({ kind: await kindNamed(ctx.dbRead, p.orgId, x.kind), query: x.query, columns: x.columns })));
  const parts: { kind: KindRow; find: FindQuery; columns: Readonly<Record<string, readonly string[]>> }[] = [];
  for (const x of [{ kind: current, query: view.query, columns: own }, ...others]) {
    const find = x.kind ? await compiled(x.query) : undefined;
    if (x.kind && find) parts.push({ kind: x.kind, find, columns: x.columns });
  }
  const done = (await compiled(view.done ?? DONE_WINDOW)) ?? {};
  const names = view.span.columns.map((c) => c.name).filter((n) => n !== OFF_BOARD);
  const heldIn = (name: string): (Held & { readonly find: FindQuery })[] =>
    parts.flatMap(({ kind, find, columns }) => {
      const has = new Set(kind.definition.states.map((s) => s.id));
      const placed = new Set(names.flatMap((n) => columns[n] ?? []));
      const states = name === OFF_BOARD ? [...has].filter((s) => !placed.has(s)) : (columns[name] ?? []).filter((s) => has.has(s));
      return states.length ? [{ kind, states, find }] : [];
    });
  const columns = [...view.span.columns.filter((c) => c.name !== OFF_BOARD), { name: OFF_BOARD, limit: undefined }].flatMap((c, i): SpanColumn[] => {
    const held = heldIn(c.name);
    if (!held.length) return [];
    const slices = held.flatMap(({ kind, states, find }) => {
      const ends = new Set(kind.definition.states.filter((s) => s.class === 'done').map((s) => s.id));
      const [over, live] = [states.filter((s) => ends.has(s)), states.filter((s) => !ends.has(s))];
      return [...(live.length ? [slice(kind, live, find)] : []), ...(over.length ? [slice(kind, over, find, done)] : [])];
    });
    return [{ id: `col-${i}`, name: c.name, limit: c.limit, held: held.map(({ kind, states }) => ({ kind, states })), find: union(slices) }];
  });
  // Every part failed: the board shows nothing and says why, never every item of the kind.
  const find: FindQuery = parts.length ? union(parts.map((x) => slice(x.kind, undefined, x.find))) : { keys: [] };
  return { kinds: parts.length ? parts.map((x) => x.kind) : [current], find, columns, ...(problem ? { problem } : {}) };
}

/** What each column holds, as the page counted it: its cards under the reader's own narrowing, and all of them, for its limit. */
export type SpanCounts = Readonly<Record<string, { readonly shown: number; readonly all: number }>>;

/** The board with the span's columns in place of the kind's states, each card in the column its own kind's state sits in. */
export function foldSpan(src: ListSource, span: BoardSpan, counts: SpanCounts, doneNote: string): ListSource {
  const at = new Map(span.columns.flatMap((c) => c.held.flatMap((h) => h.states.map((s) => [`${h.kind.address}\n${s}`, c.id] as const))));
  const groups = span.columns.map((c): Group => {
    const states = c.held.flatMap((h) => h.states.map((s) => h.kind.definition.states.find((x) => x.id === s)!));
    const words = [...new Set(states.map((s) => s.text))];
    const mark: Mark = { kind: 'ring', cls: states[0]!.class };
    const n = counts[c.id];
    const note = words.length > 1 ? `Holds ${words.join(', ')}` : states.every((s) => s.class === 'done') ? doneNote : undefined;
    return { id: c.id, text: c.name, mark, ...(n ? { count: n.shown } : {}), ...(c.limit !== undefined && n ? { limit: { most: c.limit, now: n.all } } : {}), ...(note ? { note } : {}), drop: c.held.map((h) => moveDrop(h.kind.definition, h.states[0]!, h.kind.address)), ...(states.every((s) => s.class === 'parked') ? { folded: true } : {}) };
  });
  return {
    ...src,
    groupings: src.groupings.map((g): Grouping => (g.id === 'state' ? { ...g, groups } : g)),
    rows: src.rows.map((r) => ({ ...r, groups: { ...r.groups, state: at.get(`${r.groups['kind']}\n${r.groups['state']}`) ?? '' } })),
  };
}
