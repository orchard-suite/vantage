/**
 * How a note reads after its edits and retractions (VAN-3006): the SQL
 * every reader of notes shares, so `#notes`, the item page, the resume
 * card, and the search index agree on what a note says now.
 */
import type { EventData } from './state.ts';

/** SQL: event `e` carries a note, as `#notes` lists them. */
export const NOTE_EVENT = (e: string): string => `(${e}.type in ('noted', 'attested') or (${e}.type in ('moved', 'measured') and ${e}.data ? 'note'))`;
/** SQL: nobody retracted note `e`. A read across several items names them as `among`, so the check reads the log by item whatever join the planner picks (VAN-3122). */
export const UNRETRACTED = (e: string, among?: string): string =>
  `not exists (select 1 from item_events r where r.item_id = ${e}.item_id${among ? ` and r.item_id = any(${among})` : ''} and r.type = 'note-retracted' and (r.data ->> 'note')::bigint = ${e}.position)`;
/** SQL: the words the newest edit gave note `e`, or null when nobody edited it. */
export const EDITED = (e: string): string => `(select x.data ->> 'text' from item_events x where x.item_id = ${e}.item_id and x.type = 'note-edited' and (x.data ->> 'note')::bigint = ${e}.position order by x.position desc limit 1)`;

/** SQL: who the newest change made note `e` for, or null when it stands as it was written (VAN-3155). */
export const AUDIENCE_NOW = (e: string): string => `(select x.data ->> 'audience' from item_events x where x.item_id = ${e}.item_id and x.type = 'note-audience' and (x.data ->> 'note')::bigint = ${e}.position order by x.position desc limit 1)`;

/** SQL: note `e` is from a place that noted the item again later: the newer note says it now (VAN-3085), and the history keeps both. */
export const RESTATED = "(e.type = 'noted' and e.data ? 'from' and exists (select 1 from item_events n where n.item_id = e.item_id and n.type = 'noted' and n.data ->> 'from' = e.data ->> 'from' and n.position > e.position))";

/** The words of a note-carrying event. */
export function noteText(d: EventData): string | undefined {
  if (d.type === 'noted') return d.text;
  if (d.type === 'moved' || d.type === 'measured' || d.type === 'attested') return d.note;
  return undefined;
}

/** The event with its note's words replaced by an edit's. */
export function withNote(d: EventData, text: string | null | undefined): EventData {
  if (text === null || text === undefined) return d;
  if (d.type === 'noted') return { ...d, text };
  if (d.type === 'moved' || d.type === 'measured' || d.type === 'attested') return { ...d, note: text };
  return d;
}
