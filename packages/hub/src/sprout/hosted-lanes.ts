/**
 * A batch a host sent, by conversation (ORC-0077, "The conversation is the
 * line's unit"). Order matters only inside one conversation, so each
 * conversation's frames are taken in the order they came, beside every
 * other conversation's, and the events of one that came together are
 * written together however the host mixed them. An answer to a command is
 * its conversation's, in order with its events: an answer to a start comes
 * before what the opened session says. A hello names no conversation and is
 * the host's own, taken before the rest.
 */
import { isEvent, isHello, isReply, type EventFrame, type FromHost, type Hello, type Reply } from '@vantage/host/contract';
import type { Db } from '../db/db.ts';

/** What one conversation's part of a batch is: its answers one at a time, and each run of its events as one write. */
export type Part = { readonly reply: Reply } | { readonly events: EventFrame[] };

/** A batch split by conversation: the hellos, and each conversation's parts; answers to commands the hub no longer holds go together, in a part of no conversation. */
export interface Lanes {
  readonly hellos: readonly Hello[];
  readonly lanes: readonly (readonly Part[])[];
}

/** The row a command's id names on the wire (`hc_<row>`). */
const rowOf = (re: string): string | undefined => /^hc_(\d+)$/.exec(re)?.[1];

/** Splits a batch by conversation; an answer goes with the conversation its command was for. */
export async function lanesOf(db: Db, frames: readonly FromHost[]): Promise<Lanes> {
  const rows = frames.flatMap((f) => (isReply(f) && rowOf(f.re) !== undefined ? [rowOf(f.re)!] : []));
  const of = new Map((rows.length ? await db.query<{ id: string; conversation_id: string }>('select id::text as id, conversation_id from sprout_host_commands where id = any($1::bigint[])', [rows]) : []).map((r) => [r.id, r.conversation_id]));
  const hellos: Hello[] = [];
  const lanes = new Map<string, Part[]>();
  const lane = (conversation: string): Part[] => lanes.get(conversation) ?? lanes.set(conversation, []).get(conversation)!;
  for (const f of frames) {
    if (isHello(f)) hellos.push(f);
    else if (isReply(f)) lane(of.get(rowOf(f.re) ?? '') ?? '').push({ reply: f });
    else if (isEvent(f)) {
      const parts = lane(f.conversation);
      const last = parts.at(-1);
      if (last && 'events' in last) last.events.push(f);
      else parts.push({ events: [f] });
    }
  }
  return { hellos, lanes: [...lanes.values()] };
}
