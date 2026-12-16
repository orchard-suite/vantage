/**
 * What a dashboard's panels read over (VAN-5072): its range and its
 * choices, as the dashboard sets them and as the reader changed them on the
 * page. The page's address carries the reader's: `range=7d`, and
 * `v.<choice>=<key>,<key>` for each choice's picks, so a link opens the
 * board as its sender saw it. Pure: the hub reads it and the app writes it.
 */
import { DEFAULT_RANGE, RANGES, type DashboardFilters, type DashboardVar, type Range } from '../../dashboards/range.ts';

export interface PanelFilters {
  readonly range: Range;
  /** Each choice's picked keys, by its id. */
  readonly picks: Readonly<Record<string, readonly string[]>>;
}

export const NO_FILTERS: PanelFilters = { range: DEFAULT_RANGE, picks: {} };

/** A choice as the page draws it: what it offers, and what the reader picked. */
export interface BoardVar extends DashboardVar {
  readonly picked: readonly string[];
}

/** What the page's bar of filters draws, when the dashboard sets any or holds a panel. */
export interface BoardFilters {
  readonly range: Range;
  readonly vars: readonly BoardVar[];
  /** What the dashboard itself sets, which a save keeps. */
  readonly saved: DashboardFilters;
}

/** The most keys one choice holds. */
export const MOST_PICKS = 24;
const isRange = (v: string | undefined): v is Range => (RANGES as readonly string[]).includes(v ?? '');

/** The filters a board reads over: the reader's from the address, else the dashboard's own. */
export function filtersFrom(set: DashboardFilters, query: Readonly<Record<string, string | undefined>>): PanelFilters {
  const asked = query['range'];
  const range = isRange(asked) ? asked : (set.range ?? DEFAULT_RANGE);
  const picks: Record<string, readonly string[]> = {};
  for (const v of set.vars ?? []) {
    const keys = (query[`v.${v.id}`] ?? '').split(',').map((k) => k.trim()).filter(Boolean).slice(0, MOST_PICKS);
    if (keys.length) picks[v.id] = keys;
  }
  return { range, picks };
}

/** The bar the page draws for those filters. */
export const boardFilters = (set: DashboardFilters, f: PanelFilters): BoardFilters => ({ range: f.range, vars: (set.vars ?? []).map((v) => ({ ...v, picked: f.picks[v.id] ?? [] })), saved: set });

/** The address's query for a board's filters: what the reader changed from the dashboard's own. */
export function filtersQuery(set: DashboardFilters, f: PanelFilters): string {
  const q = new URLSearchParams();
  if (f.range !== (set.range ?? DEFAULT_RANGE)) q.set('range', f.range);
  for (const [id, keys] of Object.entries(f.picks)) if (keys.length) q.set(`v.${id}`, keys.join(','));
  return q.toString();
}
