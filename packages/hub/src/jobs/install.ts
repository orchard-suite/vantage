/**
 * Job installs (VAN-3106, ORC-0062). A job is an agent template the
 * estate's runtime (Graft) runs; an admin installs one into one workspace,
 * on request, and the install is the consent. A workspace job works on the
 * workspace and its owner turns it on; a personal job names the people it
 * serves, and each of them turns it on for themselves. The hub holds the
 * install, its switches and settings, and posts each run to the runtime;
 * it never runs a job itself. Like a routine (VAN-3054), an install is its
 * events: one pure fold turns them into the row, written in the same
 * transaction.
 *
 * A live template (ORC-0063) is installed the same way and is no job:
 * nothing fires it. It gives Sprout its tools for each person who opens
 * the workspace, and its owner turns it on as they do a workspace job.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { ulid } from '../decisions/ulid.ts';
import { toOutbox } from '../events/outbox.ts';
import type { EventType } from '../tracking/state.ts';
import type { Option, Values } from './fit.ts';
import type { Fence } from './fence.ts';
import type { InstallBudget } from './budget.ts';
import { servedBy } from '../proving/org.ts';

/** Where text and links name the installs, and one by id. */
export const INSTALLS = 'installs';

export const MODES = ['workspace', 'personal', 'live'] as const;
export type Mode = (typeof MODES)[number];
/** What a job does with what it finds: proposes it for a person to accept, or does it where the policy allows (VAN-3082). */
export const ACTS = ['suggest', 'do'] as const;
export type Acts = (typeof ACTS)[number];
/** How a triage install weighs a request from outside its space's team (VAN-3210): by the hostile reading, the shipped default, or by the door's questions alone. Inside work is always weighed lightly. */
export const OUTSIDE = ['strict', 'open'] as const;
export type Outside = (typeof OUTSIDE)[number];

/** The item events an install on items may start on. */
export const JOB_EVENTS: readonly EventType[] = ['created', 'changed', 'moved', 'noted', 'attached', 'linked', 'assigned', 'delegated', 'scoped', 'ran', 'measured', 'attested'];

/** What fires an install. Each passes a plain check first, so a clock alone never starts a model (ORC-4007). */
export type JobTrigger =
  /** A day of a person's journal saved: once a day, after the day's first quiet spell. Personal jobs only. */
  | { readonly on: 'journal' }
  /** A person's finished turns waiting for their journal (JNL-5002): once a conversation goes quiet, one run for the burst. Personal jobs only. */
  | { readonly on: 'turns' }
  /** Item events of these types in the install's workspace, on items of these kinds (every kind when none). */
  | { readonly on: 'item'; readonly events: readonly EventType[]; readonly kinds?: readonly string[] }
  /** A five-field cron in the estate's time zone; it fires only when something changed since the last run. */
  | { readonly on: 'schedule'; readonly cron: string }
  /** A clock time (`HH:MM`) every night, read in each person's own time zone; it hands the job that day. It fires only when their journal changed since its last run; with each, it fires every night, changed or not, and again for a night that was missed (nights.ts). Personal jobs only. */
  | { readonly on: 'nightly'; readonly at: string; readonly each?: boolean }
  /** The times each person picked among its template's (VAN-3112); with each, it runs at every one, and otherwise only when something changed. */
  | { readonly on: 'times'; readonly each: boolean }
  /** Approved work in the install's workspace left stale by a change: once for each change, at the version it has now (VAN-3111). Workspace jobs only. */
  | { readonly on: 'stale' }
  /** A plan in the install's space whose graph wants a reader (VAN-3211): once for each set of work a draft holds, and once for each standstill of a running plan. Workspace jobs only. */
  | { readonly on: 'plan' }
  /** Work in the workspace released with nobody closing it (VAN-3129): once for each item at each release, and again when it becomes an orphan. */
  | { readonly on: 'released' }
  /** A done item in the workspace owed its showcase (VAN-3143): once for each item, when the work under it has come to rest, and again when a piece finishes or a release lands under it. Workspace jobs only. */
  | { readonly on: 'showcase' }
  /** The space's requests (VAN-3134): the install is the space's triage agent. It fires on each one sent to it; with itself, the hub sends it each one that reaches new. Workspace jobs only. */
  | { readonly on: 'triage'; readonly itself: boolean }
  /** Requests filed on another hub for the space that no item here answers yet (VAN-3213), as its `vantage-hub` connectors' intake reads them: once for each, and again a day later while none answers it. Workspace jobs only. */
  | { readonly on: 'intake' }
  /** A sampled run of a job Vantage ships in the install's space (VAN-3216): the install is the space's reviewer, and grades it. Workspace jobs only. */
  | { readonly on: 'review' }
  /** Nothing fires it: a live template's tools are called in Sprout, by a person who is there (ORC-0063). */
  | { readonly on: 'live' };

/** The triggers that read the item events: their installs share one pass over them, and one bookmark of how far it read. */
export const EVENT_TRIGGERS: readonly JobTrigger['on'][] = ['item', 'triage'];

/** One person a personal job names, and whether it is on for them. */
export interface InstallPerson {
  readonly user: string;
  readonly on: boolean;
  /** Who last turned it on or off for them: themselves, or an admin. */
  readonly by: string | null;
  readonly at: string | null;
  /** The values they picked for the template's settings; absent holds each setting's first choice. */
  readonly values?: Values;
}

export interface Settings {
  readonly acts: Acts;
  readonly model: string | null;
  /** What its runs may spend over a rolling window (VAN-3119); null is none of its own. */
  readonly budget: InstallBudget | null;
  readonly guidance: string;
  readonly trigger: JobTrigger;
  /** How a triage install weighs an outside request; every install holds it, and only a triage install reads it. */
  readonly outside: Outside;
}

export interface Install extends Settings {
  readonly id: string;
  readonly orgId: string;
  readonly workspaceId: string;
  readonly template: string;
  readonly mode: Mode;
  readonly onBy: string | null;
  readonly onAt: string | null;
  readonly people: readonly InstallPerson[];
  readonly request: string | null;
  readonly installedBy: string;
  readonly installedAt: string;
  readonly removedAt: string | null;
  readonly removedBy: string | null;
  readonly position: number;
  /** The rule that installed it in every workspace of a kind, if one did (VAN-3112). */
  readonly rule: string | null;
  /** The settings its template offers. */
  readonly options: readonly Option[];
  /** A workspace job's values for them. */
  readonly values: Values;
  /** Where its runs may write, as its template said when it was installed (VAN-2024). */
  readonly fence: Fence | null;
  /** The job of the same person it starts after, as its template says now (VAN-3217). */
  readonly after: string | null;
}

export type InstallData =
  /** One installed before VAN-3210 names no `outside`, and folds to strict. */
  | ({ readonly type: 'installed'; readonly workspaceId: string; readonly template: string; readonly mode: Mode; readonly people: readonly string[]; readonly request: string | null; readonly rule?: string | null; readonly options?: readonly Option[]; readonly fence?: Fence | null; readonly after?: string | null } & Omit<Settings, 'outside'> & { readonly outside?: Outside })
  /** Values picked for the template's settings: the workspace job's, or one person's. */
  | { readonly type: 'valued'; readonly values: Values; readonly person?: string }
  | ({ readonly type: 'changed' } & Partial<Settings>)
  /** The people a personal job names: those added start off, and those taken away are gone. */
  | { readonly type: 'named'; readonly add: readonly string[]; readonly remove: readonly string[] }
  /** A switch: the workspace job's, or one person's on a personal job. The actor may be an admin acting for them. */
  | { readonly type: 'switched'; readonly on: boolean; readonly person?: string }
  | { readonly type: 'removed' }
  /** What its template says now of its settings and the job it starts after (VAN-3217): the hub follows a new version of it, and no person acts. */
  | { readonly type: 'templated'; readonly options: readonly Option[]; readonly after: string | null };

export interface InstallEvent {
  readonly position: number;
  readonly id: string;
  readonly installId: string;
  readonly actorId: string | null;
  readonly at: string;
  readonly data: InstallData;
}

/** Folds one event into the install before it; `undefined` before the first. */
export function foldInstall(before: Install | undefined, e: InstallEvent, orgId: string): Install {
  const d = e.data;
  if (d.type === 'installed') {
    if (before) throw new Error(`install ${e.installId} is made twice`);
    const people = d.mode === 'personal' ? d.people.map((user) => ({ user, on: false, by: null, at: null })) : [];
    return { id: e.installId, orgId, workspaceId: d.workspaceId, template: d.template, mode: d.mode, acts: d.acts, model: d.model, budget: d.budget, guidance: d.guidance, trigger: d.trigger, outside: d.outside ?? 'strict', onBy: null, onAt: null, people, request: d.request, installedBy: e.actorId ?? '', installedAt: e.at, removedAt: null, removedBy: null, position: e.position, rule: d.rule ?? null, options: d.options ?? [], values: {}, fence: d.fence ?? null, after: d.after ?? null };
  }
  if (!before) throw new Error(`event ${e.id} comes before install ${e.installId} was made`);
  const s = { ...before, position: e.position };
  switch (d.type) {
    case 'changed': {
      const { type: _type, ...terms } = d;
      return { ...s, ...Object.fromEntries(Object.entries(terms).filter(([, v]) => v !== undefined)) };
    }
    case 'named': {
      const kept = before.people.filter((x) => !d.remove.includes(x.user));
      const added = d.add.filter((u) => !kept.some((x) => x.user === u)).map((user) => ({ user, on: false, by: null, at: null }));
      return { ...s, people: [...kept, ...added] };
    }
    case 'switched':
      if (d.person === undefined) return { ...s, onBy: d.on ? e.actorId : null, onAt: d.on ? e.at : null };
      return { ...s, people: before.people.map((x) => (x.user === d.person ? { ...x, on: d.on, by: e.actorId, at: e.at } : x)) };
    case 'valued':
      if (d.person === undefined) return { ...s, values: d.values };
      return { ...s, people: before.people.map((x) => (x.user === d.person ? { ...x, values: d.values } : x)) };
    case 'removed':
      return { ...s, removedAt: before.removedAt ?? e.at, removedBy: before.removedBy ?? e.actorId };
    case 'templated':
      return { ...s, options: d.options, after: d.after };
  }
}

/** Whether a person is named and has the job on; for a workspace job or a live template, whether it is on. */
export function isOn(i: Pick<Install, 'mode' | 'onBy' | 'people' | 'removedAt'>, person?: string): boolean {
  if (i.removedAt) return false;
  if (i.mode !== 'personal') return i.onBy !== null;
  return i.people.some((x) => x.user === person && x.on);
}

interface Row {
  readonly id: string;
  readonly org_id: string;
  readonly workspace_id: string;
  readonly template: string;
  readonly mode: Mode;
  readonly acts: Acts;
  readonly model: string | null;
  readonly budget: InstallBudget | null;
  readonly guidance: string;
  readonly trigger: JobTrigger;
  readonly outside: Outside;
  readonly on_by: string | null;
  readonly on_at: Date | null;
  readonly people: InstallPerson[];
  readonly request: string | null;
  readonly installed_by: string;
  readonly installed_at: Date;
  readonly removed_at: Date | null;
  readonly removed_by: string | null;
  readonly position: string | number;
  readonly rule: string | null;
  readonly options: Option[];
  readonly values: Values;
  readonly fence: Fence | null;
  readonly after: string | null;
}

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

const fromRow = (r: Row): Install => ({
  id: r.id,
  orgId: r.org_id,
  workspaceId: r.workspace_id,
  template: r.template,
  mode: r.mode,
  acts: r.acts,
  model: r.model,
  budget: r.budget,
  guidance: r.guidance,
  trigger: r.trigger,
  outside: r.outside,
  onBy: r.on_by,
  onAt: iso(r.on_at),
  people: r.people,
  request: r.request,
  installedBy: r.installed_by,
  installedAt: new Date(r.installed_at).toISOString(),
  removedAt: iso(r.removed_at),
  removedBy: r.removed_by,
  position: Number(r.position),
  rule: r.rule,
  options: r.options,
  values: r.values,
  fence: r.fence,
  after: r.after,
});

export async function installById(db: Db, orgId: string, id: string, lock = false): Promise<Install | undefined> {
  const r = await maybe<Row>(db, `select * from job_installs where org_id = $1 and id = $2${lock ? ' for update' : ''}`, [orgId, id]);
  return r ? fromRow(r) : undefined;
}

/** An install of the organization, or of a proving space opened from it: what the organization's runtime may run. */
export async function servedInstall(db: Db, home: string, id: string): Promise<Install | undefined> {
  const r = await maybe<Row>(db, `select * from job_installs where id = $2 and ${servedBy('org_id', '$1')}`, [home, id]);
  return r ? fromRow(r) : undefined;
}

/** The installs named, removed ones too: a month's runs name the install that made them. */
export async function installsByIds(db: Db, orgId: string, ids: readonly string[]): Promise<Install[]> {
  if (!ids.length) return [];
  return (await db.query<Row>('select * from job_installs where org_id = $1 and id = any($2::text[]) order by installed_at', [orgId, [...ids]])).map(fromRow);
}

/** Every install of the templates named, in every space. */
export async function installsOfTemplates(db: Db, orgId: string, templates: readonly string[]): Promise<Install[]> {
  if (!templates.length) return [];
  return (await db.query<Row>('select * from job_installs where org_id = $1 and template = any($2::text[]) order by installed_at', [orgId, [...templates]])).map(fromRow);
}

/** The installs not removed: in one organization, or in one workspace. */
export async function liveInstalls(db: Db, orgId: string, workspaceId?: string): Promise<Install[]> {
  const rows = workspaceId
    ? await db.query<Row>('select * from job_installs where org_id = $1 and workspace_id = $2 and removed_at is null order by template', [orgId, workspaceId])
    : await db.query<Row>('select * from job_installs where org_id = $1 and removed_at is null order by installed_at', [orgId]);
  return rows.map(fromRow);
}

/** The live installs that name a person, in any workspace. */
export async function installsNaming(db: Db, orgId: string, userId: string): Promise<Install[]> {
  return (await db.query<Row>("select * from job_installs where org_id = $1 and removed_at is null and mode = 'personal' and people @> $2::jsonb order by template", [orgId, JSON.stringify([{ user: userId }])])).map(fromRow);
}

/** The workspaces a template is installed in now: where its agent may act (VAN-3106). */
export async function installedWorkspaces(db: Db, orgId: string, template: string): Promise<string[]> {
  return (await db.query<{ workspace_id: string }>('select distinct workspace_id from job_installs where org_id = $1 and template = $2 and removed_at is null', [orgId, template])).map((r) => r.workspace_id);
}

/** Whether a workspace's owner stopped every job in it. */
export async function heldWorkspace(db: Db, workspaceId: string): Promise<{ by: string; at: string } | undefined> {
  const r = await maybe<{ held_by: string; held_at: Date }>(db, 'select held_by, held_at from job_holds where workspace_id = $1', [workspaceId]);
  return r ? { by: r.held_by, at: new Date(r.held_at).toISOString() } : undefined;
}

/** A new install's id: `ins_` and a lower-case ulid, so it sorts by when it was made. */
export const newInstallId = (): string => `ins_${ulid().toLowerCase()}`;

/** Appends one event and writes the row it folds to; the broker hears of it once the transaction commits (VAN-6002). Call inside a transaction. */
export async function appendInstall(tx: Db, orgId: string, installId: string, before: Install | undefined, data: InstallData, actor: { readonly userId: string } | null): Promise<Install> {
  const id = ulid();
  const row = (await tx.query<{ position: string | number; at: Date }>('insert into job_install_events (id, org_id, install_id, type, actor_id, data) values ($1, $2, $3, $4, $5, $6) returning position, at', [id, orgId, installId, data.type, actor?.userId ?? null, JSON.stringify(data)]))[0]!;
  const a = foldInstall(before, { position: Number(row.position), id, installId, actorId: actor?.userId ?? null, at: new Date(row.at).toISOString(), data }, orgId);
  const values = [a.id, a.acts, a.model, a.budget === null ? null : JSON.stringify(a.budget), a.guidance, JSON.stringify(a.trigger), a.onBy, a.onAt, JSON.stringify(a.people), a.removedAt, a.removedBy, a.position, JSON.stringify(a.values), a.outside, JSON.stringify(a.options), a.after];
  if (before) await tx.query('update job_installs set acts = $2, model = $3, budget = $4, guidance = $5, trigger = $6, on_by = $7, on_at = $8, people = $9, removed_at = $10, removed_by = $11, position = $12, "values" = $13, outside = $14, options = $15, after = $16 where id = $1', values);
  else await tx.query('insert into job_installs (id, acts, model, budget, guidance, trigger, on_by, on_at, people, removed_at, removed_by, position, "values", outside, options, after, org_id, workspace_id, template, mode, request, installed_by, installed_at, rule, fence) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)', [...values, a.orgId, a.workspaceId, a.template, a.mode, a.request, a.installedBy, a.installedAt, a.rule, a.fence]);
  // The pass reads from here on: an install fires on what happens after it, even before the first pass runs.
  if (EVENT_TRIGGERS.includes(a.trigger.on)) await tx.query('insert into job_cursors (org_id, position) select $1, coalesce(max(position), 0) from item_events where org_id = $1 on conflict do nothing', [orgId]);
  const subject = `${INSTALLS}/${a.id}`;
  await toOutbox(tx, orgId, {
    id,
    type: `vantage.install.${data.type}`,
    subject,
    time: new Date(row.at).toISOString(),
    suite: { actor: actor ? `person:${actor.userId}` : 'system:hub', authority: actor ? `person:${actor.userId}` : 'system:hub', cause: actor ? 'request' : 'template', effects: [subject] },
    data: { install: a.id, template: a.template, mode: a.mode, ...(data.type === 'switched' && data.person ? { person: `user:${data.person}` } : {}), ...(data.type === 'switched' ? { on: data.on } : {}) },
  });
  return a;
}

/** An install's events, oldest first: its history, each naming who acted and, for a switch, for whom. */
export async function installEvents(db: Db, installId: string, limit = 200): Promise<InstallEvent[]> {
  const rows = await db.query<{ position: string; id: string; install_id: string; actor_id: string | null; at: Date; data: InstallData }>('select position, id, install_id, actor_id, at, data from job_install_events where install_id = $1 order by position desc limit $2', [installId, limit]);
  return rows.reverse().map((r) => ({ position: Number(r.position), id: r.id, installId: r.install_id, actorId: r.actor_id, at: new Date(r.at).toISOString(), data: r.data }));
}

/** An install's events folded from the start, beside the row; equal when the row comes from the events. */
export async function rebuildInstall(db: Db, orgId: string, id: string): Promise<{ folded: Install | undefined; stored: Install | undefined }> {
  const stored = await installById(db, orgId, id);
  const events = (await installEvents(db, id, 100_000));
  return { folded: events.reduce<Install | undefined>((s, e) => foldInstall(s, e, orgId), undefined), stored };
}

/** What the admin set for every job: the models an install may pick, the one the estate names as its strongest, and the organization's monthly cap. */
export interface JobSettings {
  readonly models: readonly string[];
  /** The model the estate names as its strongest, which an install whose model is `strongest` runs on; null when it names none. */
  readonly strongest: string | null;
  readonly cap: number | null;
  /** Whether another hub may read its jobs' scores, with a token an admin made (ORC-0084); off until an admin turns it on. */
  readonly shareScores: boolean;
}

/** The model an install names to run on whichever model its estate calls strongest at each run. */
export const STRONGEST = 'strongest';

/** The models an install may name: the word `strongest` once the estate names one, then each model an admin allows. */
export const pickable = (s: Pick<JobSettings, 'models' | 'strongest'>): string[] => [...(s.strongest ? [STRONGEST] : []), ...s.models];

/** The model an install's runs use: its own, the estate's strongest when it names that, or null for its template's. */
export const modelFor = (i: Pick<Install, 'model'>, s: Pick<JobSettings, 'strongest'>): string | null => (i.model === STRONGEST ? s.strongest : i.model);

export async function jobSettings(db: Db, orgId: string): Promise<JobSettings> {
  const r = await maybe<{ models: string[]; strongest: string | null; cap: string | number | null; share_scores: boolean }>(db, 'select models, strongest, cap, share_scores from job_settings where org_id = $1', [orgId]);
  return { models: r?.models ?? [], strongest: r?.strongest ?? null, cap: r?.cap === null || r?.cap === undefined ? null : Number(r.cap), shareScores: r?.share_scores ?? false };
}

/** For each of `workspaceIds`, what a reader sees on its Jobs page (every workspace job and live template, and the personal jobs that name them) and how many of those are on. */
export async function jobCounts(db: Db, orgId: string, userId: string, workspaceIds: readonly string[]): Promise<Map<string, { readonly installed: number; readonly on: number }>> {
  if (!workspaceIds.length) return new Map();
  const named = JSON.stringify([{ user: userId }]);
  const rows = await db.query<{ workspace_id: string; installed: number; on: number }>(
    `select workspace_id,
            count(*) filter (where mode <> 'personal' or people @> $3::jsonb)::int as installed,
            count(*) filter (where (mode <> 'personal' and on_by is not null) or (mode = 'personal' and people @> $4::jsonb))::int as on
       from job_installs where org_id = $1 and removed_at is null and workspace_id = any($2::text[]) group by workspace_id`,
    [orgId, [...workspaceIds], named, JSON.stringify([{ user: userId, on: true }])],
  );
  return new Map(rows.filter((r) => r.installed > 0).map((r) => [r.workspace_id, { installed: r.installed, on: r.on }]));
}
