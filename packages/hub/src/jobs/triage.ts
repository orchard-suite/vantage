/**
 * The triage agent (VAN-3134): a workspace job installed into a space, whose
 * trigger is `triage`. Where one is installed and on, a kind's moves and
 * states marked `job: triage` are open there: a person sends a request to
 * the agent with one press, or, when the install triages by itself, the hub
 * sends each request that reaches its start state, and each one already
 * there when it is turned on. A request with the agent
 * waits on no person. Where none is, those moves are not offered and the
 * gate refuses them. When the install is turned off or removed, each item
 * still with it goes back where it came from, with a note. An item a run
 * left with it is never forgotten: it goes to a new run, and back to
 * people once `TRIES` runs got to it and none sorted it.
 */
import { JOB_ACTS, type JobAct } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { append, HUB, stateById } from '../tracking/store.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { classOf, kindById, type KindDef } from '../tracking/kinds.ts';
import { holdingAsk } from '../tracking/question-shape.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import type { Principal } from '../auth/principal.ts';
import { liveWorkspace } from '../in-service.ts';
import { holds, levelOf } from '../scopes/level.ts';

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
/** The same words where they start a sentence. */
export const JOB_NAMED: Readonly<Record<JobAct, string>> = { triage: 'The triage agent' };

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
  return db.query<{ id: string; key: string }>(
    `select i.id, i.key from items i join item_kinds k on k.id = i.kind_id
      where i.workspace_id = $1 and i.class = 'not-started' and not ${holdingAsk('i')}
        and exists (select 1 from jsonb_array_elements(k.definition -> 'states') s where s ->> 'id' = i.state and s ->> 'job' = $2)
      order by i.created_at`,
    [workspaceId, act],
  );
}

/**
 * The items in a workspace a person could send to a job doing this act that
 * wait there with no word from anyone, oldest first: filed, or given back by
 * the hub. One the job itself handed back stays with people, as does one its
 * asker answered back (VAN-3149) or one with a question open (VAN-3137).
 */
export async function itemsBeforeJob(db: Db, workspaceId: string, act: JobAct): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `select i.id from items i join item_kinds k on k.id = i.kind_id
      where i.workspace_id = $1 and i.class = 'not-started' and jsonb_array_length(i.questions) = 0
        and exists (select 1 from jsonb_array_elements(k.definition -> 'moves') m join jsonb_array_elements(k.definition -> 'states') s on s ->> 'id' = m ->> 'to'
                     where m ->> 'from' = i.state and m ->> 'job' = $2 and s ->> 'job' = $2)
        and coalesce((select e.actor_kind from item_events e where e.item_id = i.id and e.type = 'moved' order by e.position desc limit 1), $3) = $3
      order by i.created_at`,
    [workspaceId, act, HUB.kind],
  );
  return rows.map((r) => r.id);
}

/** Gives one item still with the job back to be worked by people, as the job's own hand back would, with a note that says why. Answers whether it was with it. */
export async function giveBack(db: Db, orgId: string, itemId: string, act: JobAct, note: string): Promise<boolean> {
  return itemTransaction(db, async (tx) => {
    const before = await stateById(tx, itemId, true);
    const kind = before && (await kindById(tx, before.kindId));
    const move = kind ? backMove(kind.definition, before.state, act) : undefined;
    if (!before || !kind || !move) return false;
    const def = kind.definition;
    const members = await membersOf(tx, orgId, def);
    await append(tx, { orgId, itemId, before, data: { type: 'moved', from: before.state, to: move.to, class: classOf(def, move.to)!, note }, actor: HUB, key: undefined, answer: `${before.key}: given back`, named: (x) => namedBy(def, x, members) });
    return true;
  });
}

/** How many ended runs may get to an item and leave it with the job before it goes back to people. */
export const TRIES = 2;

/** One fire of a workspace's agent, as what it did with the items it was handed is read. */
interface Handed {
  readonly at: Date;
  /** The items it was handed, in the order it takes them: oldest first. */
  readonly keys: readonly string[];
  /** Whether its run was seen to end. */
  readonly over: boolean;
  /** Whether the runtime refused it, so it had no run. */
  readonly refused: boolean;
  /** The items its run moved on or asked about. */
  readonly sorted: readonly string[];
}

/** Whether a run got to an item: it stopped short of it when all it sorted came before it. */
function gotTo(h: Handed, key: string): boolean {
  const at = h.keys.indexOf(key);
  const sorted = h.sorted.map((k) => h.keys.indexOf(k));
  return !sorted.length || sorted.some((n) => n > at);
}

/** The items in a workspace that wait on the job and that no run holds, each with the runs that were handed it since it came. One whose newest fire the runtime refused is not among them: a new fire would be refused the same way. */
async function leftWithJob(db: Db, workspaceId: string, act: JobAct): Promise<{ id: string; key: string; runs: readonly Handed[] }[]> {
  const waiting = await itemsWithJob(db, workspaceId, act);
  if (!waiting.length) return [];
  // It came when it was last sent there, or last answered while it sat there.
  const came = new Map(
    (await db.query<{ item_id: string; at: Date }>("select e.item_id, max(e.at) as at from item_events e join items i on i.id = e.item_id where e.item_id = any($1::text[]) and (e.type = 'answered' or (e.type = 'moved' and e.data ->> 'to' = i.state)) group by e.item_id", [waiting.map((w) => w.id)])).map((r) => [r.item_id, new Date(r.at).getTime()]),
  );
  const fires = await db.query<Handed>(
    `select f.at, coalesce(f.cause -> 'keys', jsonb_build_array(f.cause ->> 'first')) as keys, f.told_at is not null as over, f.refused is not null as refused,
            array(select distinct i.key from item_events e join items i on i.id = e.item_id where e.org_id = f.org_id and e.run = f.run and e.at >= f.at and e.type in ('moved', 'asked')) as sorted
       from job_fires f join job_installs j on j.id = f.install_id
      where j.workspace_id = $1 and j.trigger ->> 'on' = $2 and f.held is null and f.at >= $3 and f.cause ? 'first' order by f.at`,
    [workspaceId, act, new Date(Math.min(...waiting.map((w) => came.get(w.id) ?? 0)))],
  );
  return waiting.flatMap((w) => {
    const handed = fires.filter((f) => new Date(f.at).getTime() >= (came.get(w.id) ?? 0) && f.keys.includes(w.key));
    const runs = handed.filter((f) => !f.refused);
    return handed.at(-1)?.refused || runs.some((r) => !r.over) ? [] : [{ ...w, runs }];
  });
}

/**
 * What ended runs left with the job: each item `TRIES` of them got to and
 * could not sort goes back to people, with a note. Answers whether any
 * other a run was handed still waits, so the job is due again for it now;
 * one no run was handed yet has its check coming.
 */
export async function afterRuns(db: Db, orgId: string, workspaceId: string, act: JobAct): Promise<boolean> {
  let again = false;
  for (const { id, key, runs } of await leftWithJob(db, workspaceId, act)) {
    if (runs.filter((r) => gotTo(r, key)).length >= TRIES) await giveBack(db, orgId, id, act, `${JOB_NAMED[act]} tried this ${TRIES} times and could not sort it, so this comes back to be worked here.`);
    else again ||= runs.length > 0;
  }
  return again;
}

/** Gives back what waits on a job whose fire was held back: no run comes for it, so people work it. */
export async function afterHeld(db: Db, orgId: string, workspaceId: string, act: JobAct, held: string): Promise<void> {
  for (const { id } of await leftWithJob(db, workspaceId, act)) await giveBack(db, orgId, id, act, `${JOB_NAMED[act]} could not run: ${held}. So this comes back to be worked here.`);
}

/** Gives back every item still with the job, when its install is turned off or removed and no other install in the space does the act. */
export async function handBack(db: Db, orgId: string, workspaceId: string, act: JobAct, why: string): Promise<number> {
  if ((await jobActsIn(db, [workspaceId])).get(workspaceId)?.includes(act)) return 0;
  const note = `${JOB_NAMED[act]} ${why}, so this comes back to be worked here.`;
  let n = 0;
  for (const { id } of await itemsWithJob(db, workspaceId, act)) if (await giveBack(db, orgId, id, act, note)) n++;
  return n;
}

/** Whether an install's trigger is a job act's: the install is that agent. */
export async function installAct(db: Db, installId: string): Promise<{ act: JobAct; workspaceId: string; orgId: string } | undefined> {
  const r = await maybe<{ on: string; workspace_id: string; org_id: string }>(db, "select trigger->>'on' as on, workspace_id, org_id from job_installs where id = $1", [installId]);
  return r && r.on === 'triage' ? { act: 'triage', workspaceId: r.workspace_id, orgId: r.org_id } : undefined;
}

/**
 * The spaces a triage run reads beside its install's (VAN-3189): each space
 * that every asker of the requests waiting on it may open by their own
 * grants, in service, never restricted, at the install space's level or
 * lower. It opens them as a viewer, so it writes nothing there. A waiting
 * request with no person as its asker leaves it none.
 */
export async function triageReads(db: Db, p: Pick<Principal, 'orgId' | 'run' | 'token'>): Promise<string[]> {
  const scope = p.token?.scope;
  if (!p.run || p.token?.kind !== 'automation' || scope?.reach !== 'installs' || !scope.workspaceIds?.length) return [];
  const fire = await maybe<{ workspace_id: string; level: string | null }>(
    db,
    "select j.workspace_id, w.level from job_fires f join job_installs j on j.id = f.install_id and j.removed_at is null and j.trigger ->> 'on' = 'triage' join workspaces w on w.id = j.workspace_id where f.org_id = $1 and f.run = $2 and j.workspace_id = any($3::text[])",
    [p.orgId, p.run, [...scope.workspaceIds]],
  );
  if (!fire) return [];
  const waiting = await itemsWithJob(db, fire.workspace_id, 'triage');
  if (!waiting.length) return [];
  const askers = await db.query<{ asker_id: string | null }>('select asker_id from items where id = any($1::text[])', [waiting.map((w) => w.id)]);
  if (askers.some((a) => !a.asker_id)) return [];
  const rows = await db.query<{ id: string; level: string | null }>(
    `select w.id, w.level from workspaces w
      where w.org_id = $1 and w.id <> $3 and ${liveWorkspace('w')} and coalesce(w.level, 'internal') <> 'restricted'
        and not exists (select 1 from unnest($2::text[]) a(uid) where not (
          w.owner_user_id = a.uid or exists (select 1 from grants g where g.workspace_id = w.id and g.role in ('author', 'viewer') and (
            (g.subject_kind = 'org' and g.subject_id = w.org_id)
            or (g.subject_kind = 'user' and g.subject_id = a.uid)
            or (g.subject_kind = 'team' and g.subject_id in (select tm.team_id from team_members tm where tm.user_id = a.uid))))))`,
    [p.orgId, [...new Set(askers.map((a) => a.asker_id!))], fire.workspace_id],
  );
  return rows.filter((r) => holds(levelOf(fire.level), levelOf(r.level))).map((r) => r.id);
}
