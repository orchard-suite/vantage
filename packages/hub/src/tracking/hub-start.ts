/**
 * The hub starts the work a run is seen to build (VAN-3136, VAN-5035). A
 * builder in a repository never moves its item, so where the hub claims
 * one for it (by a commit it made, or by the Start that opened it), the
 * hub also makes the move its person's agent would: out of where work
 * starts, into the state that draws `work stops`. A claim a run makes by
 * hand starts nothing: it may still ask, or set the item aside.
 */
import type { Db } from '../db/db.ts';
import type { KindDef } from './kinds.ts';
import { classOf } from './kinds.ts';
import { isStale } from './footing-read.ts';
import { showsProof } from './proof-shows.ts';
import type { EventData, ItemState } from './state.ts';
import { mirrorsLive, stopsIn } from './worked.ts';

/**
 * The move that puts an item its run is building under way; none where it
 * is under way already, where people or a tracker move it, where the move
 * asks for something or is a person's, or where the item is stale.
 */
export async function hubStart(tx: Db, def: KindDef, s: ItemState): Promise<EventData[]> {
  if (s.class !== 'not-started' || showsProof(def)) return [];
  const to = def.moves.find((m) => m.from === s.state && stopsIn(def, m.to) && !m.needs?.length && !m.approval && !m.people && !m.step && (m.who ?? ['author']).some((w) => w === 'author' || w === 'proof'))?.to;
  if (!to || (await mirrorsLive(tx, s.workspaceId)) || (await isStale(tx, s.id))) return [];
  return [{ type: 'moved', from: s.state, to, class: classOf(def, to)!, note: 'an agent is building it' }];
}
