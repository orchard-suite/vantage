/**
 * What a move itself sets on the item that makes it (VAN-3175 point 5), as
 * events the store lays on in the move's own transaction. It reads the kind
 * and nothing else, so every writer of a move passes it.
 */
import type { LifecycleMove } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { ownership } from './ownership.ts';
import type { EventData, ItemState, LabelValue, Owner } from './state.ts';

type Values = { readonly labels: Readonly<Record<string, LabelValue | null>>; readonly owner?: Owner | null; readonly scope?: string | null };

/** The events that lay values on an item, and the fields they change; none for a value it holds already. */
export function laid(s: ItemState, v: Values): { readonly events: EventData[]; readonly what: string[] } {
  const labels = Object.fromEntries(Object.entries(v.labels).filter(([k, x]) => (x === null ? s.labels[k] !== undefined : s.labels[k] !== x)));
  const who = ownership(s, v.owner, v.scope, undefined);
  return { events: [...(Object.keys(labels).length ? [{ type: 'changed' as const, labels }] : []), ...who.events.map((e) => e.data)], what: [...Object.keys(labels), ...who.what] };
}

/** What a move the item just made sets on it: its labels, and its owner. `actor` is the person who made it, for a move that hands them the item; with none, that owner stays. */
export function setEvents(s: ItemState, move: Pick<LifecycleMove, 'set' | 'owner'>, actor: string | null): ReturnType<typeof laid> {
  const to = move.owner === 'asker' ? s.askerId : move.owner === 'actor' ? actor : undefined;
  const owner = move.owner === 'none' ? null : to ? { kind: 'user' as const, id: to } : undefined;
  const { events, what } = laid(s, { labels: move.set ?? {}, ...(owner !== undefined ? { owner } : {}) });
  return { events: events.map((e) => (e.type === 'changed' || e.type === 'assigned' || e.type === 'delegated' ? { ...e, onMove: true as const } : e)), what };
}

/** The move an item of this kind made between two states, where its writer did not name it: the one with values to set, and among those the hub's own for the hub. Moves with nothing to set answer none. */
export async function madeMove(tx: Db, kindId: string, from: string, to: string, byHub: boolean): Promise<LifecycleMove | undefined> {
  const rows = await tx.query<{ m: LifecycleMove }>("select m from item_kinds k, jsonb_array_elements(k.definition -> 'moves') m where k.id = $1 and m ->> 'from' = $2 and m ->> 'to' = $3", [kindId, from, to]);
  const moves = rows.map((r) => r.m);
  const proof = (m: LifecycleMove): boolean => (m.who ?? []).includes('proof');
  const made = moves.find((m) => proof(m) === byHub) ?? moves[0];
  return made && (made.set || made.owner) ? made : undefined;
}
