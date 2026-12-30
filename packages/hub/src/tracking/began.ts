/**
 * When a claim's work began, and when it ended (VAN-3169). A claim starts
 * when it is written, and a run ends when it finishes. Work done before it
 * had an item is filed after: the run that did it claims the item and says
 * in `began` when the work started, finishes it and says in `ended` when
 * the work was over, and every read of how long the work lasted runs from
 * the one to the other. The events keep their own times.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { CONNECTION_RUN } from '../auth/principal.ts';

/** When the work of a claimed event `c` began, as SQL: what the claim says, else when it was written. */
export const CLAIM_BEGAN = (c: string): string => `coalesce((${c}.data ->> 'began')::timestamptz, ${c}.at)`;

/** When the work of a run record `r` (a `ran` event) ended, as SQL: what the record says, null when it says none. */
export const RUN_ENDED = (r: string): string => `(${r}.data -> 'run' ->> 'ended')::timestamptz`;

/**
 * The instant a claim says its work began, checked: only an agent's run
 * says one. `turn` is when its person last wrote, the start of the turn
 * the work was done in, and `session` is when the session opened: two
 * instants the hub knows, for an agent with no clock. Any other is the
 * agent's own word, no earlier than its session's start and no later
 * than now. The hub bounds it; it cannot check it closer.
 */
export async function beganOf(db: Db, orgId: string, run: string | undefined, began: string | undefined, now = Date.now()): Promise<string | undefined> {
  if (began === undefined) return undefined;
  if (!run) throw badRequest("began goes with an agent's claim: the work a session did before it had an item. A person's own claim starts when they take it");
  const row = await maybe<{ started_at: Date; turn: string | null; turn_at: Date | null }>(db, 'select started_at, turn, turn_at from runs where org_id = $1 and id = $2', [orgId, run]);
  if (!row) throw badRequest('began is bounded by your session, and the hub first hears of this run with this claim; leave began out');
  if (began === 'session') return row.started_at.toISOString();
  if (began === 'turn') {
    if (row.turn !== 'agent' || !row.turn_at) throw badRequest('the hub has not heard when this turn started; say began as session, for when your session opened, or as an instant');
    return row.turn_at.toISOString();
  }
  const at = Date.parse(began);
  if (Number.isNaN(at)) throw badRequest(`began is turn (when your person last wrote), session (when your session opened), or an instant such as ${new Date(now).toISOString()}`);
  if (at > now) throw badRequest('began is when the work started, so it is never after now; leave it out for work that starts with this claim');
  // A connection its session's hooks have not reported for yet is a run of its own, from its first call (VANW-1460).
  if (at < row.started_at.getTime() && run.startsWith(CONNECTION_RUN)) throw badRequest(`began is bounded by your session, and this connection is not tied to its session yet: the hub has heard it only since ${row.started_at.toISOString()}. The session ties it when its hooks next report, at the next tool call; claim again then`);
  if (at < row.started_at.getTime()) throw badRequest(`began is no earlier than your session's start, ${row.started_at.toISOString()}: a claim covers only work this session did`);
  return new Date(at).toISOString();
}

/** Work that was over before it was filed: when it began, as its claim said, and when it ended. */
export interface Filed {
  readonly began: Date;
  readonly ended: Date;
}

/**
 * The instant a finish says its work ended, checked: only for work whose
 * claim said when it began, since work claimed before it starts ends with
 * its finish. `turn` is when its person last wrote, for work that was over
 * before they asked to have it filed. Any other is the agent's own word,
 * after the work began and no later than now.
 */
export async function endedOf(db: Db, orgId: string, run: string | undefined, itemId: string, ended: string | undefined, now = Date.now()): Promise<Filed | undefined> {
  if (ended === undefined) return undefined;
  if (!run) throw badRequest("ended goes with an agent's finish: the work a session did before it had an item. A person's own work ends when they finish it");
  const row = await maybe<{ began: Date | null; turn: string | null; turn_at: Date | null }>(
    db,
    `select r.turn, r.turn_at,
            (select min((c.data ->> 'began')::timestamptz) from item_events c
              where c.item_id = $3 and c.run = r.id and c.type = 'claimed' and c.data ? 'began'
                and c.position > coalesce((select max(q.position) from item_events q where q.item_id = $3 and q.type = 'ran'), 0)) as began
       from runs r where r.org_id = $1 and r.id = $2`,
    [orgId, run, itemId],
  );
  if (!row?.began) throw badRequest('ended goes with work your claim said began before it: claim the item with began first. Work you claimed before you started ends with this finish; leave ended out');
  if (ended === 'turn' && (row.turn !== 'agent' || !row.turn_at)) throw badRequest('the hub has not heard when this turn started; say ended as an instant');
  const at = ended === 'turn' ? row.turn_at!.getTime() : Date.parse(ended);
  if (Number.isNaN(at)) throw badRequest(`ended is turn (when your person last wrote), or an instant such as ${new Date(now).toISOString()}`);
  if (at > now) throw badRequest('ended is when the work was over, so it is never after now; leave it out for work that ends with this finish');
  if (at <= row.began.getTime()) throw badRequest(`ended is after the work began, ${row.began.toISOString()}, as your claim said`);
  return { began: row.began, ended: new Date(at) };
}
