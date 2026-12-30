/**
 * How a background run may end a person's task. A personal job behind a
 * fence (VAN-2024) may drop a task, or bring one back, on its own person's
 * tasks in their personal space; no other background run may. A task that
 * asks its person for a checkpoint (VAN-3161) is theirs alone: no run
 * closes, drops, or reopens it, or takes off the label that says so. A
 * drop is an act on the run's delivery with its note and its own Undo,
 * kept in the write that made it, and it leaves once the task is back.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { forbidden } from '../http.ts';
import { droppedAct, droppedBack } from '../desk/acts.ts';
import { OWN } from '../jobs/fence.ts';
import { kindById, rootOf } from './kinds.ts';
import type { EventData, ItemState } from './state.ts';

const closed = (cls: ItemState['class']): boolean => cls === 'done' || cls === 'parked';

/** Whether an event takes the checkpoint label off a task, or changes it. */
const unmarks = (s: ItemState, d: EventData): boolean => d.type === 'changed' && d.labels?.['checkpoint'] !== undefined && d.labels['checkpoint'] !== s.labels['checkpoint'];

/** Whether the run is a fenced job's for this person, and the task is theirs: in their personal space, with no other owner. */
async function theirOwn(tx: Db, p: Principal, s: ItemState): Promise<boolean> {
  if (!p.run || (s.owner && !(s.owner.kind === 'user' && s.owner.id === p.userId))) return false;
  return !!(await maybe(
    tx,
    `select 1 from job_fires f join job_installs i on i.id = f.install_id join workspaces w on w.id = $4
      where f.org_id = $1 and f.run = $2 and f.person = $3 and i.mode = 'personal' and i.fence = $5 and w.kind = 'personal' and w.owner_user_id = $3`,
    [p.orgId, p.run, p.userId, s.workspaceId, OWN],
  ));
}

/** Judges one event on a task as its write lands, and keeps or clears the act a drop leaves. Any other event passes with no read. */
export async function taskEnds(ctx: Pick<AppContext, 'log' | 'metrics'>, tx: Db, p: Principal, prior: ItemState | undefined, d: EventData): Promise<void> {
  if (!prior) return;
  const marked = prior.labels['checkpoint'] !== undefined;
  const parks = d.type === 'moved' && d.class === 'parked';
  const returns = d.type === 'moved' && prior.class === 'parked' && !parks;
  const ends = d.type === 'moved' && (closed(d.class) || closed(prior.class));
  if (!parks && !returns && !(p.background && marked && (ends || unmarks(prior, d)))) return;
  const kind = await kindById(tx, prior.kindId);
  if (!kind || rootOf(kind.definition) !== 'task') return;
  if (p.background && marked) throw forbidden(`${prior.key} asks its person for a checkpoint, so only they close, drop, or reopen it; leave it open and say so in your report`);
  if (p.background && !(await theirOwn(tx, p, prior))) throw forbidden(`${prior.key} was not ${parks ? 'dropped' : 'brought back'}: a background run does that only as a personal job with fence: own, on its own person's tasks in their personal space. Leave a note that says why it should be, and its person decides`);
  if (parks && d.note) await droppedAct({ ...ctx, db: tx }, p, prior, d.note);
  if (returns) await droppedBack(tx, p, prior.id);
}
