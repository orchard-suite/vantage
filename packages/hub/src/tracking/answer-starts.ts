/**
 * Whether a person's answer starts an agent once no session resumes it
 * (VAN-3065): the rule the answer is written by. `answer-go.ts` does the
 * starting.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { hostsOf, sharedHost } from '../sprout/hosts.ts';
import { mayStart } from '../starters.ts';
import type { Found } from './access.ts';
import { builderTakes } from './go.ts';
import { rootOf, stateOf } from './kinds.ts';
import { isOwner } from './owner.ts';
import type { ItemState, Question } from './state.ts';

/** Whether the item is one an agent goes on with once it is answered: open work a builder takes, that nobody set aside or held back, with no open part that is the work instead. */
async function workable(db: Db, f: Pick<Found, 'kind' | 'locked' | 'managed' | 'bundled'>, s: ItemState): Promise<boolean> {
  const def = f.kind.definition;
  if (s.class === 'done' || s.class === 'parked' || s.heldBack || s.go?.paused || stateOf(def, s.state)?.aside || !builderTakes(rootOf(def))) return false;
  if (f.locked || f.managed || f.bundled) return false;
  return !(await maybe(db, "select 1 as x from item_links l join items p on p.id = l.item_id where l.rel = 'part-of' and l.target = $1 and p.class not in ('done', 'parked') limit 1", [s.id]));
}

/** Whether a run that asked had taken the item up, so its work goes on with the answer; a run that asked in passing left no work behind. */
async function workedBy(db: Db, itemId: string, run: string | null): Promise<boolean> {
  return !!run && !!(await maybe(db, "select 1 as x from item_events where item_id = $1 and type = 'claimed' and data ->> 'run' = $2 limit 1", [itemId, run]));
}

/**
 * Whether this person's answer to this question starts an agent on the item
 * once no session resumes it: they own it, what asked is a step or the run
 * that worked it, they may start builders in its space (VAN-2045), and a
 * place of theirs runs it. An answer is no press on Start, so where they may
 * not, it starts nobody and asks nobody: the agent that asked reads it next.
 */
export async function answerStarts(db: Db, f: Pick<Found, 'kind' | 'locked' | 'managed' | 'bundled'>, s: ItemState, q: Question, p: Pick<Principal, 'orgId' | 'userId' | 'teamIds'>): Promise<boolean> {
  if (q.start || (!q.agent && q.by !== null) || !isOwner(s.owner, p)) return false;
  if (!q.step && !(await workedBy(db, s.id, q.run))) return false;
  if (!(await workable(db, f, s)) || !(await mayStart(db, p.userId, s.workspaceId))) return false;
  return (await sharedHost(db, p.orgId)) || (await hostsOf(db, p)).length > 0;
}
