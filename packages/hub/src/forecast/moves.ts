/**
 * When an item really moved (VAN-3030). Each move of an item into a class of
 * state, at the time it happened: the event's own time, when a move made
 * from proof had its proof land (VAN-3057), and for an item copied from
 * another tracker the tracker's time, never the day the hub copied it
 * (VAN-3038). A copied item's moves from before the copy are in its
 * tracker's history, which the hub keeps as `tracked` events; a status there
 * counts when a state of the item's kind has the same name. Flow, a
 * forecast, and a forecast played again all read the moves from here.
 */

/** When an event happened: a move made from proof, when its proof landed (VAN-3057). */
export const EVENT_AT = "least(e.at, coalesce((e.data ->> 'proven')::timestamptz, e.at))";

/** The fields a tracker keeps an item's status in, in lower case. */
const STATUS_FIELDS = "('status', 'state')";

/** The status changes in a `tracked` event `e` of an item of kind `kind` (SQL), each with the state of that kind it names, as `h.state` and `h.class`. */
export const STATUS_MOVES = (kind: string): string => `cross join lateral (
  select hs ->> 'id' as state, hs ->> 'class' as class
    from jsonb_array_elements(e.data -> 'changes') hc join item_kinds hk on hk.id = ${kind} cross join lateral jsonb_array_elements(hk.definition -> 'states') hs
   where lower(hc ->> 'field') in ${STATUS_FIELDS} and lower(hs ->> 'text') = lower(hc ->> 'to')) h`;

/**
 * When a copied item's own `created` event `e` put it in its class, as SQL:
 * the day its tracker closed or opened it. A tracker does not say when work
 * on a ticket under way began but in its history, so the copy counts such a
 * ticket from the day it was copied, and its history, where there is one,
 * from the day it really began.
 */
const COPIED_AT = `coalesce(case e.data ->> 'class' when 'not-started' then e.data -> 'imported' ->> 'opened' when 'in-progress' then null else e.data -> 'imported' ->> 'closed' end::timestamptz, e.at)`;

/** Every time an item (aliased `i`) entered a class, as a table of (position, type, class, at, copied); `copied` marks the event a copied item came in with. */
export const CLASS_MOVES = (i: string): string => `(select e.position, e.type, e.data ->> 'class' as class,
    case when e.type = 'mirrored' then coalesce((e.data ->> 'at')::timestamptz, e.at) when e.data ? 'imported' then ${COPIED_AT} else ${EVENT_AT} end as at, e.data ? 'imported' as copied
    from item_events e where e.item_id = ${i}.id and e.type in ('created', 'moved', 'mirrored', 'rekinded', 'restated') and e.data ->> 'class' is not null
  union all select e.position, e.type, h.class, (e.data -> 'said' ->> 'at')::timestamptz, false
    from item_events e ${STATUS_MOVES(`${i}.kind_id`)} where e.item_id = ${i}.id and e.type = 'tracked')`;

/** When work on an item (aliased `i`) began: its first move under way, as SQL; null before one. */
export const BEGAN = (i: string): string => `(select min(m.at) from ${CLASS_MOVES(i)} m where m.class = 'in-progress')`;

/** When a part `c` joined its parent by the `linked` event `e`, as SQL: when it was linked, or for a part copied from another tracker when it was opened there. */
export const JOINED_AT = (c: string): string => `coalesce((select (m.data -> 'imported' ->> 'opened')::timestamptz from item_events m where m.item_id = ${c}.id and m.type = 'created' and m.data ? 'imported' limit 1), e.at)`;

/** One item's moves in the order they happened: a copied item's by time, since its history was read after it was copied; any other's as they were written. */
export function inOrder<T extends { readonly at: Date; readonly copied?: boolean | null }>(moves: readonly T[]): readonly T[] {
  return moves.some((m) => m.copied) ? [...moves].sort((a, b) => a.at.getTime() - b.at.getTime()) : moves;
}
