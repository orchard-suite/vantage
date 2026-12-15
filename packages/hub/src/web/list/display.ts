/**
 * How one list shows its rows (VAN-5017): the view, the grouping, the
 * ordering, the properties shown, and the density, settled from four
 * layers. The address wins, so a link opens on what it names; then the
 * reader's own; then the default an author set for everyone; then the
 * list's built-in one. The shapes they are kept in are prefs/display.ts.
 * A board's columns are no layer's choice: they are the lifecycle
 * (VAN-3101), so every reader of a board sees the same columns.
 */
import type { PlaceDisplay, ViewDisplay } from '../../prefs/display.ts';
import { isView, type Density, type ViewId } from '../../prefs/views.ts';

export { VIEWS, MOUNTED, isMounted, isView, type MountedView, type ViewId, type Density } from '../../prefs/views.ts';

export const VIEW_TEXT: Record<ViewId, string> = { focus: 'Focus', schedule: 'Builders', initiatives: 'Initiatives', ranked: 'Ranked', timeline: 'Timeline', list: 'List', board: 'Board', table: 'Table', tree: 'Tree', picture: 'Picture', heat: 'Heat map' };

export interface Choice {
  readonly id: string;
  readonly text: string;
}

/** What a list can show: its views, groupings, orderings, and properties, and what it opens on when nobody chose. */
export interface DisplayOptions {
  readonly views: readonly ViewId[];
  readonly groups: readonly Choice[];
  readonly orders: readonly Choice[];
  readonly props: readonly Choice[];
  /** The grouping a board's columns always are: the lifecycle (VAN-3101). */
  readonly columns: string;
  /** The view it opens on, and each view's choices when nobody set them. */
  readonly fallback: { readonly view: ViewId; readonly base: { readonly group: string; readonly lanes?: string; readonly order: string; readonly props: readonly string[]; readonly density: Density }; readonly views?: Readonly<Partial<Record<ViewId, ViewDisplay>>> };
}

/** The display a list draws with, every choice settled. */
export interface Display {
  readonly view: ViewId;
  readonly group: string;
  /** A board's swimlanes, a second grouping; `none` for none. */
  readonly lanes: string;
  readonly order: string;
  readonly props: readonly string[];
  readonly density: Density;
}

/** Whether the reader's own choices shape what shows, or the space's default, or neither. */
export type Source = 'mine' | 'shared' | 'builtin';

const first = <T>(ok: (v: T) => boolean, ...vs: (T | undefined)[]): T | undefined => vs.find((v): v is T => v !== undefined && ok(v));

/** Settles each choice from the first layer that makes one the list can draw. */
export function resolveDisplay(o: DisplayOptions, layers: { readonly view?: string | undefined; readonly mine?: PlaceDisplay | undefined; readonly shared?: PlaceDisplay | undefined }): Display & { readonly source: Source } {
  const view = first((v: string) => isView(v) && o.views.includes(v), layers.view, layers.mine?.view, layers.shared?.view, o.fallback.view) as ViewId | undefined ?? o.views[0]!;
  const built = { ...o.fallback.base, ...o.fallback.views?.[view] };
  const mine = layers.mine?.views?.[view];
  const shared = layers.shared?.views?.[view];
  const has = (xs: readonly Choice[]) => (id: string) => xs.some((x) => x.id === id);
  const group = view === 'board' ? o.columns : (first(has(o.groups), mine?.group, shared?.group, built.group) ?? 'none');
  const order = first(has(o.orders), mine?.order, shared?.order, built.order) ?? o.orders[0]?.id ?? 'rank';
  // Lanes group by anything the columns do not.
  const lanes = first((l: string) => l !== group && (l === 'none' || has(o.groups)(l)), mine?.lanes, shared?.lanes, built.lanes) ?? 'none';
  const props = (first((p: readonly string[]) => p.some(has(o.props)), mine?.props, shared?.props, built.props) ?? []).filter(has(o.props));
  const density = mine?.density ?? shared?.density ?? built.density ?? o.fallback.base.density;
  const source: Source = layers.mine?.view !== undefined || mine ? 'mine' : layers.shared ? 'shared' : 'builtin';
  return { view, group, lanes, order, props, density, source };
}

/** The words for what a display shows: "board by state", "grouped by owner". */
export function displayWords(o: DisplayOptions, d: Display): string {
  const g = o.groups.find((x) => x.id === d.group);
  const by = g && g.id !== 'none' ? g.text.toLowerCase() : undefined;
  const lanes = d.lanes !== 'none' ? o.groups.find((x) => x.id === d.lanes)?.text.toLowerCase() : undefined;
  if (d.view === 'focus') return 'what needs you first';
  if (d.view === 'board') return `board by ${by ?? 'state'}${lanes ? `, lanes by ${lanes}` : ''}`;
  if (d.view === 'list') return by ? `grouped by ${by}` : 'one list';
  if (d.view === 'table') return `sorted by ${(o.orders.find((x) => x.id === d.order)?.text ?? d.order).toLowerCase()}`;
  return VIEW_TEXT[d.view].toLowerCase();
}
