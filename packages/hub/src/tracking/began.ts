/**
 * When a claim's work began (VAN-3169). A claim starts when it is
 * written. Work done before it had an item is filed after: the run that
 * did it claims the item and says in `began` when the work started, and
 * every read of how long a hold lasted starts there. The claim's own time
 * stays on its event.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { CONNECTION_RUN } from '../auth/principal.ts';

/** When the work of a claimed event `c` began, as SQL: what the claim says, else when it was written. */
export const CLAIM_BEGAN = (c: string): string => `coalesce((${c}.data ->> 'began')::timestamptz, ${c}.at)`;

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
