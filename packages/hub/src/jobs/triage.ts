/**
 * The triage agent (VAN-3134): a workspace job installed into a space, whose
 * trigger is `triage`. Where one is installed and on, a kind's moves and
 * states marked `job: triage` are open there: a person sends a request to
 * the agent with one press, or, when the install triages by itself, the hub
 * sends each request that reaches its start state. A request with the agent
 * waits on no person. Where none is, those moves are not offered and the
 * gate refuses them. When the install is turned off or removed, each item
 * still with it goes back where it came from, with a note.
 */
import { JOB_ACTS, type JobAct } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { append, HUB, stateById } from '../tracking/store.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { classOf, kindById, type KindDef } from '../tracking/kinds.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';

/** The job acts installed and on in each of these workspaces. */
export async function jobActsIn(db: Db, workspaceIds: readonly string[]): Promise<Map<string, JobAct[]>> {
  const out = new Map<string, JobAct[]>();
  if (!workspaceIds.length) return out;
  const rows = await db.query<{ workspace_id: string; on: string }>("select workspace_id, trigger->>'on' as on from job_installs where workspace_id = any($1::text[]) and removed_at is null and on_by is not null and trigger->>'on' = any($2::text[])", [[...new Set(workspaceIds)], JOB_ACTS]);
  for (const r of rows) out.set(r.workspace_id, [...new Set([...(out.get(r.workspace_id) ?? []), r.on as JobAct])]);
  return out;
}

/** The job acts installed and on in one workspace, read only for a kind that names one. */
export async function jobActsFor(db: Db, def: KindDef, workspaceId: string): Promise<JobAct[]> {
  if (!namesJob(def)) return [];
  return (await jobActsIn(db, [workspaceId])).get(workspaceId) ?? [];
}

/** Whether a kind's lifecycle names a job anywhere. */
export const namesJob = (def: KindDef): boolean => def.moves.some((m) => m.job) || def.states.some((s) => s.job);

/** The state an item waits on a job in, when its state is one. */
export const jobOfState = (def: KindDef, state: string): JobAct | undefined => def.states.find((s) => s.id === state)?.job;

/** The move a person makes to send an item from this state to the job: into a state that waits on it. */
export const sendMove = (def: KindDef, from: string, act: JobAct) => def.moves.find((m) => m.from === from && m.job === act && !(m.who ?? []).includes('job') && jobOfState(def, m.to) === act);

/** The move the job makes to give an item back from its state to where a person works it. */
export const backMove = (def: KindDef, state: string, act: JobAct) => def.moves.find((m) => m.from === state && m.job === act && (m.who ?? []).includes('job') && classOf(def, m.to) === 'not-started' && !jobOfState(def, m.to));

/** The words that name the agent doing an act. */
export const JOB_WORDS: Readonly<Record<JobAct, string>> = { triage: 'the triage agent' };

/**
 * Sends one item to the job, as the hub, when it still sits where the move
 * starts: what an install that triages by itself does to each item that
 * reaches its start state. Answers whether it sent it.
 */
export async function sendToJob(db: Db, orgId: string, itemId: string, act: JobAct): Promise<boolean> {
  return itemTransaction(db, async (tx) => {
    const before = await stateById(tx, itemId, true);
    if (!before) return false;
    const kind = await kindById(tx, before.kindId);
    const move = kind ? sendMove(kind.definition, before.state, act) : undefined;
    if (!kind || !move) return false;
    const def = kind.definition;
    const members = await membersOf(tx, orgId, def);
    await append(tx, { orgId, itemId, before, data: { type: 'moved', from: before.state, to: move.to, class: classOf(def, move.to)! }, actor: HUB, key: undefined, answer: `${before.key}: sent to ${JOB_WORDS[act]}`, named: (x) => namedBy(def, x, members) });
    return true;
  });
}

/** The items in a workspace that wait on a job doing this act, oldest first; one with a question open waits on a person until it is answered (VAN-3137). */
export async function itemsWithJob(db: Db, workspaceId: string, act: JobAct): Promise<{ id: string; key: string }[]> {
  const rows = await db.query<{ id: string; key: string; kind_id: string; state: string }>("select i.id, i.key, i.kind_id, i.state from items i where i.workspace_id = $1 and i.class = 'not-started' and jsonb_array_length(i.questions) = 0 order by i.created_at", [workspaceId]);
  const defs = new Map<string, KindDef | undefined>();
  const out: { id: string; key: string }[] = [];
  for (const r of rows) {
    if (!defs.has(r.kind_id)) defs.set(r.kind_id, (await kindById(db, r.kind_id))?.definition);
    const def = defs.get(r.kind_id);
    if (def && jobOfState(def, r.state) === act) out.push({ id: r.id, key: r.key });
  }
  return out;
}

/**
 * Gives back every item still with the job, when its install is turned off
 * or removed and no other install in the space does the act: each moves
 * back as the job's own hand back would, with a note that says why.
 */
export async function handBack(db: Db, orgId: string, workspaceId: string, act: JobAct, why: string): Promise<number> {
  if ((await jobActsIn(db, [workspaceId])).get(workspaceId)?.includes(act)) return 0;
  let n = 0;
  for (const { id: itemId } of await itemsWithJob(db, workspaceId, act)) {
    const moved = await itemTransaction(db, async (tx) => {
      const before = await stateById(tx, itemId, true);
      if (!before) return false;
      const kind = await kindById(tx, before.kindId);
      const move = kind ? backMove(kind.definition, before.state, act) : undefined;
      if (!kind || !move) return false;
      const def = kind.definition;
      const members = await membersOf(tx, orgId, def);
      const note = `${JOB_WORDS[act][0]!.toUpperCase()}${JOB_WORDS[act].slice(1)} ${why}, so this comes back to be worked here.`;
      await append(tx, { orgId, itemId, before, data: { type: 'moved', from: before.state, to: move.to, class: classOf(def, move.to)!, note }, actor: HUB, key: undefined, answer: `${before.key}: given back`, named: (x) => namedBy(def, x, members) });
      return true;
    });
    if (moved) n++;
  }
  return n;
}

/** Whether an install's trigger is a job act's: the install is that agent. */
export async function installAct(db: Db, installId: string): Promise<{ act: JobAct; workspaceId: string; orgId: string } | undefined> {
  const r = await maybe<{ on: string; workspace_id: string; org_id: string }>(db, "select trigger->>'on' as on, workspace_id, org_id from job_installs where id = $1", [installId]);
  return r && r.on === 'triage' ? { act: 'triage', workspaceId: r.workspace_id, orgId: r.org_id } : undefined;
}
