/**
 * The answer to the hub's question about a plan whose morning check could
 * not be done (VAN-3211, plan-auto.ts). Starting it without the check runs
 * the plan, as the person who answered; anything else has it checked
 * again, and their words go to whoever checks it.
 */
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { enqueue } from '../worker/jobs.ts';
import { START_UNCHECKED } from './hub-questions.ts';
import type { KindDef } from './kinds.ts';
import type { EventData, ItemState } from './state.ts';

/** What the answer does to the plan, and what it says it did. */
export async function uncheckedAnswered(tx: Db, def: KindDef, s: ItemState, p: Pick<Principal, 'userId'>, picked: string | undefined, words: string | undefined): Promise<{ readonly events: readonly { readonly id: string; readonly data: EventData }[]; readonly line: string }> {
  const to = picked === START_UNCHECKED ? def.moves.find((m) => m.from === s.state && def.states.find((x) => x.id === m.to)?.class === 'in-progress')?.to : undefined;
  if (to) return { events: [{ id: s.id, data: { type: 'moved', from: s.state, to, class: 'in-progress', note: 'Started without its check.' } }], line: 'it starts now' };
  await enqueue(tx, { kind: 'plan-morning', orgId: s.orgId, payload: {}, dedupeKey: `plan-morning:${s.orgId}` });
  return { events: [{ id: s.id, data: { type: 'self-start', by: p.userId, again: true, ...(words ? { says: words } : {}) } }], line: 'it is checked again, and starts once that is done' };
}
