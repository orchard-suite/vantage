/**
 * A saved query's list (VAN-3042, VAN-3068), drawn as the Work list is
 * (VAN-5073): the same rows, with what a query of requests needs beside
 * them: the work behind each, a grouping by where that work stands, and
 * each day's sentence saying how much of that work is done. It shows as a
 * list, a board, the timeline, or the flow of waits, which a query of the
 * work around some items opens on.
 */
import type { DisplayOptions, ViewId } from './list/display.ts';
import type { Group, Grouping, Prop } from './list/model.ts';
import type { WorkBehind } from '../tracking/work-behind.ts';

/** The looks a saved query shows, in the order its head lists them. */
export const QUERY_VIEWS: readonly ViewId[] = ['list', 'board', 'timeline', 'flow'];

export const WORK_PROP: Prop = { id: 'work', text: 'Work behind it', track: 'minmax(160px,320px)' };

/** Where a reader's display of a saved query is kept. */
export const queryPlace = (slug: string): string => `queries/${slug}`;

/** A saved query's page in a look, with the bar's query where it differs from the saved text. */
export function queryHref(slug: string, view?: ViewId, query?: string): string {
  const p = new URLSearchParams();
  if (view) p.set('view', view);
  if (query !== undefined) p.set('query', query);
  const s = p.toString();
  return `/queries/${encodeURIComponent(slug)}${s ? `?${s}` : ''}`;
}

/** What a saved query's list opens on: its own first look, with the work behind each row beside its filer. */
export function queryOptions(o: DisplayOptions, opens: ViewId): DisplayOptions {
  const props = o.fallback.base.props.flatMap((p) => (p === 'asker' ? [p, WORK_PROP.id] : [p]));
  return { ...o, fallback: { ...o.fallback, view: opens, base: { ...o.fallback.base, props: props.includes(WORK_PROP.id) ? props : [...props, WORK_PROP.id] } } };
}

const STANDS: readonly Group[] = [
  { id: 'shipped', text: 'Work shipped', mark: { kind: 'ring', cls: 'done' } },
  { id: 'building', text: 'Work building', mark: { kind: 'ring', cls: 'in-progress' } },
  { id: 'planned', text: 'Work in a plan', mark: { kind: 'ring', cls: 'not-started' } },
  { id: 'backlog', text: 'Work in the backlog', mark: { kind: 'ring', cls: 'not-started' } },
  { id: 'dropped', text: 'Work dropped', mark: { kind: 'ring', cls: 'parked' } },
  { id: '', text: 'No work named' },
];

/** The rows by where the work behind them stands. */
export const workGrouping: Grouping = { id: 'work', text: 'Where its work stands', groups: STANDS };

/** Each day's sentence, ending on how much of the work behind that day's rows is done. */
export function withWorkSay(g: Grouping, rows: readonly { readonly created: string; readonly work?: WorkBehind }[]): Grouping {
  return {
    ...g,
    groups: g.groups.map((day): Group => {
      const on = rows.filter((r) => r.created === day.id);
      const done = on.filter((r) => r.work?.cls === 'done').length;
      const say = day.say;
      if (!done || !say?.length || say[say.length - 1]!.text !== '.') return day;
      const tail = on.length === 1 ? '; the work behind it is done.' : `; the work behind ${done === on.length ? 'all' : done} of them is done.`;
      return { ...day, say: [...say.slice(0, -1), { text: tail }] };
    }),
  };
}
