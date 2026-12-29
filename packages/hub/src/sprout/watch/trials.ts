/**
 * A new version tried on the pilot before everyone has it: a model, the
 * organization's own rules, an agent, or people's own tools. While a trial is on, the people
 * of the pilot get what is new, and everyone else keeps what was there.
 * Giving it to everyone puts it in use; going back ends it, and nobody has
 * it. A trial that ended keeps both, so a version given to everyone can be
 * taken back the same way.
 */
import { randomId } from '../../crypto.ts';
import { maybe, type Db } from '../../db/db.ts';
import { conflict, notFound } from '../../http.ts';
import { once } from '../../load/loader.ts';
import { agentTemplates, type AgentTemplate, type Copy } from '../../templates/store.ts';
import { estateLayer, type EstateLayer } from '../layers.ts';
import { inPilot } from '../rollout.ts';

export type TrialKind = 'model' | 'rules' | 'agent' | 'tools';

/** One side of a trial: the model by name, the rules by their version, or the copy of the agent or the tools. */
export interface Tried {
  readonly model?: string;
  readonly version?: number;
  readonly copy?: Copy;
}

export interface Trial {
  readonly id: string;
  readonly kind: TrialKind;
  /** The agent's or the tools' name; empty for a model or the rules. */
  readonly name: string;
  readonly new: Tried;
  readonly was: Tried;
  readonly state: 'on' | 'given' | 'back';
  readonly startedAt: Date;
  readonly endedAt: Date | null;
  readonly byRule: string | null;
}

interface Row {
  readonly id: string;
  readonly kind: TrialKind;
  readonly name: string;
  readonly new: Tried;
  readonly was: Tried;
  readonly state: Trial['state'];
  readonly started_at: Date;
  readonly ended_at: Date | null;
  readonly by_rule: string | null;
}
const COLUMNS = 'id, kind, name, new, was, state, started_at, ended_at, by_rule';
const fromRow = (r: Row): Trial => ({ id: r.id, kind: r.kind, name: r.name, new: r.new, was: r.was, state: r.state, startedAt: new Date(r.started_at), endedAt: r.ended_at ? new Date(r.ended_at) : null, byRule: r.by_rule });

/** The trials on now. */
export async function trialsOn(db: Db, orgId: string): Promise<readonly Trial[]> {
  return once(`sprout-trials\n${orgId}`, ['sprout_trials'], async () => (await db.query<Row>(`select ${COLUMNS} from sprout_trials where org_id = $1 and state = 'on' order by started_at`, [orgId])).map(fromRow));
}

/** The trials a person is in: every one on, for the people of the pilot. */
export async function trialsOf(db: Db, orgId: string, userId: string): Promise<readonly Trial[]> {
  const on = await trialsOn(db, orgId);
  return on.length && (await inPilot(db, orgId, userId)) ? on : [];
}

/** The last trials that ended, newest first. */
export async function trialsPast(db: Db, orgId: string, limit = 20): Promise<Trial[]> {
  return (await db.query<Row>(`select ${COLUMNS} from sprout_trials where org_id = $1 and state <> 'on' order by ended_at desc limit $2`, [orgId, limit])).map(fromRow);
}

/** Starts a trial; one of the same thing already on gives way to it. */
export async function startTrial(db: Db, orgId: string, by: string, t: { readonly kind: TrialKind; readonly name?: string; readonly new: Tried; readonly was: Tried }): Promise<string> {
  const id = `trl_${randomId()}`;
  await db.transaction(async (tx) => {
    const on = await maybe<{ was: Tried }>(tx, "update sprout_trials set state = 'back', ended_by = $4, ended_at = now() where org_id = $1 and kind = $2 and name = $3 and state = 'on' returning was", [orgId, t.kind, t.name ?? '', by]);
    await tx.query('insert into sprout_trials (id, org_id, kind, name, new, was, started_by) values ($1, $2, $3, $4, $5, $6, $7)', [id, orgId, t.kind, t.name ?? '', JSON.stringify(t.new), JSON.stringify(on?.was ?? t.was), by]);
  });
  return id;
}

/** Keeps that something new went to everyone at once, with no trial, so it can be gone back from. */
export async function keepGiven(db: Db, orgId: string, by: string, t: { readonly kind: TrialKind; readonly name?: string; readonly new: Tried; readonly was: Tried }): Promise<void> {
  await db.query("insert into sprout_trials (id, org_id, kind, name, new, was, state, started_by, ended_by, ended_at) values ($1, $2, $3, $4, $5, $6, 'given', $7, $7, now())", [`trl_${randomId()}`, orgId, t.kind, t.name ?? '', JSON.stringify(t.new), JSON.stringify(t.was), by]);
}

/** Ends a trial that is on, once; answers it. */
export async function endTrial(db: Db, orgId: string, id: string, state: 'given' | 'back', by: string | null, rule?: 'good' | 'bad'): Promise<Trial> {
  const row = await maybe<Row>(db, `update sprout_trials set state = $3, ended_by = $4, ended_at = now(), by_rule = $5 where org_id = $1 and id = $2 and state = 'on' returning ${COLUMNS}`, [orgId, id, state, by, rule ?? null]);
  if (row) return fromRow(row);
  if (await maybe(db, 'select 1 as x from sprout_trials where org_id = $1 and id = $2', [orgId, id])) throw conflict('That trial is over already. Load the page again to see how it ended.');
  throw notFound(`trial ${id}`);
}

/** The organization's own instructions as a person's sessions read them: the version on trial for the pilot, else the live one. `trials` are those a check answers under, in place of the person's own. */
export async function estateFor(db: Db, orgId: string, userId: string, trials?: readonly Trial[]): Promise<EstateLayer> {
  const trial = (trials ?? (await trialsOf(db, orgId, userId))).find((t) => t.kind === 'rules');
  return estateLayer(db, orgId, trial?.new.version);
}

/** The runtime's templates as a person runs them: a copy on trial serves the pilot in place of the one approved. */
export async function templatesFor(db: Db, p: { readonly orgId: string; readonly userId: string }, under?: readonly Trial[]): Promise<AgentTemplate[]> {
  const [all, trials] = await Promise.all([agentTemplates(db, p.orgId), under ?? trialsOf(db, p.orgId, p.userId)]);
  const tried = new Map(trials.flatMap((t) => (t.kind === 'agent' && t.new.copy ? [[t.name, t] as const] : [])));
  return tried.size ? all.map((t) => { const on = tried.get(t.name); return on ? { ...t, approved: { ...on.new.copy!, by: null, at: on.startedAt.toISOString() } } : t; }) : all;
}
