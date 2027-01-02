/**
 * A live claim fences its item (VAN-3080, VAN-3064). Another agent run's
 * change to it is refused and names the holder. A person's move is refused
 * too while an agent's run holds it, so the run never finishes into a state
 * someone moved under it: a person aborts the run first. A note, a watch,
 * and an answer to the run still land: the item is where others talk to the
 * run that works it (VAN-3066).
 */
import { isAgent, runOf, type Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { clockOf } from '../day.ts';
import { claimHolds, freesText, holderLabel, holderText } from './liveness.ts';
import type { Claim, EventData, ItemState } from './state.ts';

/** The events that only talk on an item, which a claim never fences. */
const TALK: readonly EventData['type'][] = ['noted', 'note-edited', 'note-retracted', 'note-settled', 'note-reopened', 'rated', 'watched', 'unwatched', 'timed', 'checkpoint'];

/** Whether this call comes from the run that holds the claim: the same person, and the same run (VAN-2009). */
export function claimedBy(c: Claim, p: Principal): boolean {
  return c.userId === p.userId && c.run === runOf(p);
}

/**
 * The live claim that keeps this caller from moving the item, if one does:
 * an agent's run for a person, any run but their own for an agent. The one
 * rule: what a page, a card, or a tool offers reads it (`Caller.fenced`),
 * and so does the write, so nobody is offered a move the write refuses.
 */
export async function fencing(db: Db, p: Principal, s: Pick<ItemState, 'claim'>): Promise<Claim | undefined> {
  const c = s.claim;
  if (!c || p.module || (isAgent(p) ? claimedBy(c, p) : !c.agentId)) return undefined;
  return (await claimHolds(db, p.orgId, c)) ? c : undefined;
}

/** The refusal of a person's move while an agent's run holds the item: `say` is the line a page shows. */
export async function fencedMove(db: Db, key: string, c: Claim): Promise<HttpError> {
  return new HttpError(409, `${key} is worked by ${await holderLabel(db, c)} now; while its run holds it, abort the run first (abort, with why) to move it, or leave a note`, { say: `An agent is working on ${key} now. You can move it when the agent stops.` });
}

/** Refuses a person's move an agent's run fences. A move asks it before the gate, whose refusal names the moves open instead: none is then. */
export async function refuseFenced(tx: Db, p: Principal, s: ItemState): Promise<void> {
  const held = isAgent(p) ? undefined : await fencing(tx, p, s);
  if (held) throw await fencedMove(tx, s.key, held);
}

/** Refuses a write the item's live claim fences, naming who holds it and what the caller may do instead. */
export async function fence(tx: Db, p: Principal, s: ItemState | undefined, events: readonly { readonly id: string; readonly data: EventData }[]): Promise<void> {
  if (!s || p.module) return;
  const changes = events.filter((e) => e.id === s.id && !TALK.includes(e.data.type));
  if (!changes.length) return;
  if (!isAgent(p)) {
    // A person answers the run, ticks, and talks on the item as ever; what the run must not find changed under it is where the item stands.
    if (changes.some((e) => e.data.type === 'moved')) await refuseFenced(tx, p, s);
    return;
  }
  const held = await fencing(tx, p, s);
  if (held) throw new HttpError(409, `${s.key} is claimed by ${await holderText(tx, p, held)}; only the run that holds it writes to it, and vantage_queue offers it again ${await freesText(tx, p.orgId, held)}`);
  // A run a person stopped on this item writes to it no more, until a person resumes it; another run may take it.
  const stopped = await maybe<{ at: Date }>(
    tx,
    `select e.at from item_events e where e.item_id = $1 and e.type = 'released' and e.data ->> 'how' = 'stopped'
        and (select c.data ->> 'run' from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.position < e.position order by c.position desc limit 1) = $2
        and e.at > coalesce((select r.resumed_at from runs r where r.org_id = e.org_id and r.id = $2), '-infinity'::timestamptz)
      order by e.position desc limit 1`,
    [s.id, runOf(p)],
  );
  if (stopped) throw new HttpError(409, `a person stopped your run on ${s.key} at ${clockOf(stopped.at)}; stop working on it, and say so to your person`);
}
