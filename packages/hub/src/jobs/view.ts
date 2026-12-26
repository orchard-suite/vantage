/**
 * How an install reads to a caller: the API's answer, the text form, and
 * the pages build on one view, with people named by address and the
 * workspace by slug. The read-back the runtime takes before each run is its
 * own small answer, and only the runtime's own agent, an admin, or someone
 * who opens the workspace reads it.
 */
import { defaultValues, type Option, type Values } from './fit.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { notFound } from '../http.ts';
import { installById, isOn, jobSettings, liveInstalls, modelFor, servedInstall, type Install, type JobTrigger } from './install.ts';
import { jobRunner } from './runner.ts';
import { belongs } from './belongs.ts';
import { windowStart, type InstallBudget } from './budget.ts';
import { hubCounts, jobRuns, metersOf, spentSince, type HubCounts, type InstallMeter } from './meter.ts';
import { can } from '../roles.ts';
import { triageCounts, type TriageCounts } from './triage-meter.ts';
import { differsFromRule, type Followed } from './rule-follow.ts';
import type { SettingsInput } from './install-write.ts';

/** User ids to addresses, for every id these installs name. */
export async function addressesOf(ctx: AppContext, ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const want = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (!want.length) return new Map();
  const rows = await ctx.db.query<{ id: string; address: string | null }>('select id, lower(email) as address from users where id = any($1::text[])', [want]);
  return new Map(rows.map((r) => [r.id, r.address ?? r.id]));
}

/** One install as an answer gives it. */
export interface InstallView {
  readonly id: string;
  readonly template: string;
  readonly workspace: string;
  readonly mode: Install['mode'];
  readonly acts: Install['acts'];
  /** Its model, or null to run the template's. */
  readonly model: string | null;
  /** What its runs may spend over a rolling window (VAN-3119), or null for none of its own. */
  readonly budget: InstallBudget | null;
  readonly guidance: string;
  readonly trigger: JobTrigger;
  /** A workspace job: whether it is on, who turned it on, and when. */
  readonly on: boolean;
  readonly by: string | null;
  readonly at: string | null;
  /** A personal job: each person it names, whether it is on for them, and whether it waits for their next visit because the runtime holds no grant for them (VAN-3114). */
  readonly people: readonly { readonly address: string; readonly on: boolean; readonly waits: boolean; readonly by: string | null; readonly at: string | null; readonly values: Values }[];
  /** The settings its template offers, and a workspace job's values (VAN-3112). */
  readonly options: readonly Option[];
  readonly values: Values;
  /** The job of the same person it starts after, at a time both picked by the same name (VAN-3217). */
  readonly after: string | null;
  /** The rule that installed it into every workspace of a kind, if one did. */
  readonly rule: string | null;
  /** The settings its space holds apart from that rule (VAN-3210): chosen there, and shown so a difference is never drifted into. */
  readonly differs: readonly Followed[];
  /** How a triage install weighs a request from outside its space's team; only a triage install reads it. */
  readonly outside: Install['outside'];
  /** Whether its workspace's owner stopped every job there. */
  readonly stopped: boolean;
  readonly request: string | null;
  readonly installedBy: string;
  readonly installedAt: string;
}

export async function viewsOf(ctx: AppContext, installs: readonly Install[]): Promise<InstallView[]> {
  const who = await addressesOf(ctx, installs.flatMap((i) => [i.onBy, i.installedBy, ...i.people.flatMap((x) => [x.user, x.by])]));
  const slugs = new Map((await ctx.db.query<{ id: string; slug: string }>('select id, slug from workspaces where id = any($1::text[])', [[...new Set(installs.map((i) => i.workspaceId))]])).map((r) => [r.id, r.slug]));
  const held = new Set((await ctx.db.query<{ workspace_id: string }>('select workspace_id from job_holds where workspace_id = any($1::text[])', [[...new Set(installs.map((i) => i.workspaceId))]])).map((r) => r.workspace_id));
  const name = (id: string | null): string | null => (id ? (who.get(id) ?? id) : null);
  const rules = new Map((await ctx.db.query<{ id: string; settings: SettingsInput }>('select id, settings from job_rules where id = any($1::text[]) and removed_at is null', [[...new Set(installs.flatMap((i) => (i.rule ? [i.rule] : [])))]])).map((r) => [r.id, r.settings]));
  const ungranted = new Set((await ctx.db.query<{ id: string }>("select id from users where id = any($1::text[]) and runtime_grant = 'none'", [[...new Set(installs.flatMap((i) => i.people.map((x) => x.user)))]])).map((r) => r.id));
  return installs.map((i) => ({
    id: i.id,
    template: i.template,
    workspace: slugs.get(i.workspaceId) ?? i.workspaceId,
    mode: i.mode,
    acts: i.acts,
    model: i.model,
    budget: i.budget,
    guidance: i.guidance,
    trigger: i.trigger,
    on: i.mode !== 'personal' && isOn(i),
    by: name(i.onBy),
    at: i.onAt,
    people: i.people.map((x) => ({ address: name(x.user)!, on: x.on, waits: x.on && ungranted.has(x.user), by: name(x.by), at: x.at, values: { ...defaultValues(i.options), ...x.values } })),
    options: i.options,
    values: { ...defaultValues(i.options), ...i.values },
    after: i.after,
    rule: i.rule,
    differs: i.rule && rules.has(i.rule) ? differsFromRule(i, rules.get(i.rule)!) : [],
    outside: i.outside,
    stopped: held.has(i.workspaceId),
    request: i.request,
    installedBy: name(i.installedBy)!,
    installedAt: i.installedAt,
  }));
}

/** The installs a caller sees: every one for an admin, else those in workspaces they open and those that name them. */
export async function visibleInstalls(ctx: AppContext, p: Principal, workspaceId?: string): Promise<Install[]> {
  const all = await liveInstalls(ctx.db, p.orgId, workspaceId);
  if (can(p, 'jobs', 'read')) return all;
  const opens = new Set((await accessibleWorkspaces(ctx.db, p)).map((w) => w.id));
  return all.filter((i) => opens.has(i.workspaceId) || i.people.some((x) => x.user === p.userId));
}

/** An install the caller may see, or not found. */
export async function visibleInstall(ctx: AppContext, p: Principal, id: string): Promise<Install> {
  const i = await installById(ctx.db, p.orgId, id);
  if (!i || i.removedAt) throw notFound(`install ${id}`);
  if (can(p, 'jobs', 'read') || i.people.some((x) => x.user === p.userId)) return i;
  if ((await accessibleWorkspaces(ctx.db, p)).some((w) => w.id === i.workspaceId)) return i;
  throw notFound(`install ${id}`);
}

/** The read-back the runtime takes before each run: what it checks the fired event against. */
export interface ReadBack {
  readonly id: string;
  readonly template: string;
  readonly workspace: string;
  readonly mode: Install['mode'];
  readonly model: string | null;
  /** Its budget, which the runtime holds its runs to in place of the template's window (VAN-3119); null for none. */
  readonly budget: InstallBudget | null;
  readonly on: boolean;
  readonly by: string | null;
  readonly person: { readonly address: string; readonly on: boolean } | null;
  readonly acts: Install['acts'];
  readonly guidance: string;
  /** A triage install's weighing of an outside request (VAN-3210); none for any other job. */
  readonly outside?: Install['outside'];
}

/** Whether the caller is the runtime's own agent, made by a Platform admin: the one reader beside admins and the workspace's people. */
export async function isRunner(ctx: AppContext, p: Principal): Promise<boolean> {
  const runner = jobRunner(ctx.config);
  if (!runner || !p.agent || p.token?.kind !== 'automation') return false;
  const r = await ctx.db.query<{ ok: boolean }>("select (a.name = $2 and u.system_role = 'platform') as ok from agents a join users u on u.id = $3 where a.id = $1", [p.agent.id, runner.reader, p.userId]);
  return r[0]?.ok === true;
}

/**
 * One install as the runtime reads it back, for a person when it is
 * personal or live. A workspace whose owner stopped its jobs reads as off. The
 * runtime's agent reads every install; anyone else reads only one they
 * may see.
 */
export async function readBack(ctx: AppContext, p: Principal, id: string, address: string | undefined): Promise<ReadBack> {
  const i = (await isRunner(ctx, p)) ? await servedInstall(ctx.db, p.orgId, id) : await visibleInstall(ctx, p, id);
  if (!i || i.removedAt) throw notFound(`install ${id}`);
  const [view] = await viewsOf(ctx, [i]);
  const stopped = view!.stopped;
  const want = address?.trim().toLowerCase();
  const named = want ? view!.people.find((x) => x.address === want) : undefined;
  const on = !stopped && (i.mode === 'personal' ? view!.people.some((x) => x.on) : view!.on);
  // A live template names no people: it covers each person who belongs to its workspace (ORC-0067).
  const covered = i.mode === 'live' && want !== undefined && (await belongs(ctx.db, i.orgId, want, i.workspaceId));
  return {
    id: i.id,
    template: i.template,
    workspace: view!.workspace,
    mode: i.mode,
    // An install that names the strongest model reads back as the one the estate names now.
    model: modelFor(i, await jobSettings(ctx.db, i.orgId)),
    budget: i.budget,
    on,
    by: i.mode === 'personal' ? null : view!.by,
    person: i.mode === 'personal' && named ? { address: named.address, on: named.on && !stopped } : covered ? { address: want, on } : null,
    acts: i.acts,
    guidance: i.guidance,
    ...(i.trigger.on === 'triage' ? { outside: i.outside } : {}),
  };
}

/** A view with its meter and the hub's own counts beside it. */
export interface MeteredInstall extends InstallView {
  readonly meter: InstallMeter | null;
  /** What its runs spent in its budget's window, which ends now; null with no budget or no catalog. */
  readonly spent: number | null;
  readonly counts: HubCounts;
  /** How its verdicts held up this month, for a triage install alone (VAN-3210). */
  readonly triage?: TriageCounts;
}

/** Each install with what its runs spent and did; the catalog's error when it did not answer, and whether there is a catalog at all. */
export async function metered(ctx: AppContext, orgId: string, installs: readonly Install[], now = new Date()): Promise<{ readonly installs: MeteredInstall[]; readonly catalog: boolean; readonly error?: string }> {
  const triaging = installs.filter((i) => i.trigger.on === 'triage').map((i) => i.id);
  const [views, runs, counts, triage] = await Promise.all([viewsOf(ctx, installs), jobRuns(ctx, orgId, now), hubCounts(ctx, orgId, installs.map((i) => i.id), now), triageCounts(ctx, orgId, triaging, now)]);
  const meters = runs ? metersOf(runs.rows, now) : new Map<string, InstallMeter>();
  const out = views.map((v) => ({ ...v, meter: meters.get(v.id) ?? null, spent: runs && v.budget ? spentSince(runs.rows, v.id, windowStart(v.budget, now)) : null, counts: counts.get(v.id)!, ...(triage.has(v.id) ? { triage: triage.get(v.id)! } : {}) }));
  return { installs: out, catalog: runs !== undefined, ...(runs?.error ? { error: runs.error } : {}) };
}

/** A meter as JSON: a personal job's people as a list. */
export function meterJson(m: InstallMeter | null): Record<string, unknown> | null {
  if (!m) return null;
  return { runs: m.runs, done: m.done, failed: m.failed, open: m.open, month: m.month, unpriced: m.unpriced, months: m.months, people: [...m.people].map(([address, x]) => ({ address, spent: x.spent, runs: x.runs })) };
}
