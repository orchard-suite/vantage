/**
 * A board's shared named views on the Work tab (VAN-3101): which one is
 * open (the address, then the one the reader opened last), what it adds to
 * the board (its query, swimlanes, card fields, order, and density, the
 * reader's density still theirs), and the columns it folds the lifecycle
 * into. Plus the reader's own slice, Mine: the items they own. The bar
 * above the board picks a view, toggles Mine, and lets an author save the
 * board as it stands as a view, or remove the one open.
 */
import type { AppContext } from '../context.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { people } from '../tracking/read.ts';
import { dayOf } from '../day.ts';
import { boardViewsAt, classView, CLASS_VIEW, keepBoardViews, orderedColumns, SHIPPED_BY, type BoardView } from '../prefs/board-views.ts';
import { nameOf } from './people.ts';
import type { Display, DisplayOptions } from './list/display.ts';
import type { Group, Grouping, ListSource } from './list/model.ts';

/** A view as the bar shows it: with who made it, by name. */
export interface ShownView extends BoardView {
  readonly byName: string;
}

export interface BoardViews {
  readonly views: readonly ShownView[];
  /** The view open now; none shows the whole board. */
  readonly active?: ShownView;
  /** Only the reader's own items. */
  readonly mine: boolean;
  /** Where the board's views are kept, for an author who may change them. */
  readonly api?: string;
  /** What the reader opened that their own choice does not remember yet: a view's id, or `all`. */
  readonly remember?: string;
}

/** The query that narrows a board to the reader's own items. */
export const MINE_QUERY = 'owner: me';

/** The views of a board, and which is open: `bv` in the address names one (`all` for none), else the reader's last, else the one it ships with first, its states by class (VAN-3060). */
export async function boardViewsFor(ctx: AppContext, ws: AccessibleWorkspace, place: string, kind: KindRow | undefined, q: Readonly<Record<string, string>>, prefs: Readonly<Record<string, unknown>>): Promise<BoardViews> {
  const kept = boardViewsAt(ws.settings, place);
  // A kind's board ships with its states by class, first, until the space saves its own of that id.
  const shipped = kind && !kept.some((v) => v.id === CLASS_VIEW) ? [classView(kind.definition)] : [];
  const all = [...shipped, ...kept];
  const names = await people(ctx, kept.map((v) => v.by));
  const views = all.map((v) => ({ ...v, byName: v.by === SHIPPED_BY ? 'Vantage' : nameOf(names.get(v.by) ?? 'a person') }));
  const last = (prefs['board.view'] as Readonly<Record<string, string>> | undefined)?.[place];
  const asked = q['bv'];
  const id = asked ?? last ?? (kind ? CLASS_VIEW : undefined);
  const active = id && id !== 'all' ? views.find((v) => v.id === id) : undefined;
  const remember = asked !== undefined && (asked === 'all' || active) && asked !== (last ?? 'all') ? asked : undefined;
  const today = dayOf();
  // The day a view was last opened, kept once a day, so an author sees which views people use.
  if (active && active.opened !== today && kept.some((v) => v.id === active.id)) await keepBoardViews(ctx.db, ws.id, place, kept.map((v) => (v.id === active.id ? { ...v, opened: today } : v)));
  const author = ws.granted === 'author';
  return { views, ...(active ? { active } : {}), mine: q['mine'] === '1', ...(author ? { api: `/api/v1/workspaces/${encodeURIComponent(ws.slug)}/boards/${encodeURIComponent(kind?.address ?? 'all')}` } : {}), ...(remember ? { remember } : {}) };
}

/** The display with the open view's choices over it, each one the list can draw; the reader's density stays theirs. */
export function withView<D extends Display>(d: D, o: DisplayOptions, v: BoardView | undefined, mineDensity: Display['density'] | undefined): D {
  if (!v || d.view !== 'board') return d;
  const groups = new Set(o.groups.map((g) => g.id));
  const props = new Set(o.props.map((p) => p.id));
  const lanes = v.lanes && groups.has(v.lanes) && v.lanes !== d.group ? v.lanes : d.lanes;
  const order = v.order && o.orders.some((x) => x.id === v.order) ? v.order : d.order;
  return { ...d, lanes, order, ...(v.props ? { props: v.props.filter((p) => props.has(p)) } : {}), density: mineDensity ?? v.density ?? d.density };
}

/**
 * The board with the open view's columns: each a group of states in the
 * lifecycle's order, counting them all, its head naming the states it
 * holds. A card dropped there moves to the column's first state, or stays
 * when it already sits in one of them.
 */
export function foldColumns(src: ListSource, kind: KindRow, v: BoardView | undefined, totals: Readonly<Record<string, number>>): ListSource {
  if (!v?.columns?.length) return src;
  const states = src.groupings.find((g) => g.id === 'state');
  if (!states) return src;
  const byState = new Map(states.groups.map((g) => [g.id, g]));
  const columns = orderedColumns(kind.definition, v.columns);
  const colOf = new Map<string, string>();
  const groups: Group[] = columns.map((c, i) => {
    const id = `col-${i}`;
    for (const s of c.states) colOf.set(s, id);
    const parts = c.states.map((s) => byState.get(s)).filter((g): g is Group => g !== undefined);
    const first = parts[0];
    const count = parts.every((g) => g.count !== undefined) ? parts.reduce((n, g) => n + (g.count ?? 0), 0) : undefined;
    const holds = parts.length > 1 ? `Holds ${parts.map((g) => g.text).join(', ')}` : first?.note;
    // A column's own limit counts every item of the kind in its states; one state alone keeps that state's limit.
    const limit = c.limit !== undefined ? { most: c.limit, now: c.states.reduce((n, s) => n + (totals[s] ?? 0), 0) } : parts.length === 1 ? first?.limit : undefined;
    return { id, text: c.name, ...(first?.mark ? { mark: first.mark } : {}), ...(count !== undefined ? { count } : {}), ...(limit ? { limit } : {}), ...(holds ? { note: holds } : {}), ...(first?.drop ? { drop: first.drop } : {}), ...(parts.length && parts.every((g) => g.folded) ? { folded: true } : {}), ...(parts.length === 1 && first?.more ? { more: first.more } : {}) };
  });
  const folded: Grouping = { ...states, groups };
  return {
    ...src,
    groupings: src.groupings.map((g) => (g.id === 'state' ? folded : g)),
    rows: src.rows.map((r) => ({ ...r, groups: { ...r.groups, state: colOf.get(r.groups['state'] ?? '') ?? r.groups['state'] ?? '' } })),
  };
}

/** The bar above a board, as the page draws it: the view picker, who made the open view, and an author's save and remove. The reader's own slice is the Work tab's Mine view (VAN-3101). */
export interface BoardBar {
  readonly label: string;
  readonly views: readonly { readonly label: string; readonly href: string }[];
  /** Who made the open view; absent on the whole board. */
  readonly said?: string;
  /** What of a tracker's board the open view does not show, and why. */
  readonly note?: string;
  /** Where an author saves the board as it stands as a view, and what it saves. */
  readonly save?: { readonly api: string; readonly now: { readonly query?: string; readonly lanes?: string; readonly props: readonly string[]; readonly order: string; readonly done?: string } };
  readonly remove?: { readonly url: string; readonly name: string };
  /** The view the address opened, for the page to remember as the reader's next. */
  readonly remember?: string;
}

/** The bar above a board: the view picker, who made the open view, and an author's save and remove. */
export function boardBar(bv: BoardViews, href: (keep: { bv?: string; mine?: string }) => string, now: { readonly query?: string | undefined; readonly lanes: string; readonly props: readonly string[]; readonly order: string }): BoardBar {
  const a = bv.active;
  const views = [{ label: 'Whole board', href: href({ bv: 'all', ...(bv.mine ? { mine: '1' } : {}) }) }, ...bv.views.map((v) => ({ label: v.name, href: href({ bv: v.id, ...(bv.mine ? { mine: '1' } : {}) }) }))];
  return {
    label: `View: ${a ? a.name : 'Whole board'}`,
    views,
    ...(a ? { said: `Made by ${a.byName}${a.opened ? `, last opened ${a.opened}` : ''}.` } : {}),
    ...(a?.note ? { note: a.note } : {}),
    ...(bv.api ? { save: { api: bv.api, now: { ...(now.query ? { query: now.query } : {}), ...(now.lanes !== 'none' ? { lanes: now.lanes } : {}), props: now.props, order: now.order, ...(a?.done ? { done: a.done } : {}) } } } : {}),
    ...(bv.api && a && a.by !== SHIPPED_BY ? { remove: { url: `${bv.api}/views/${a.id}`, name: a.name } } : {}),
    ...(bv.remember ? { remember: bv.remember } : {}),
  };
}
