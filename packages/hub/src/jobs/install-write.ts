/**
 * The acts on job installs (VAN-3106). A Platform admin installs a job template
 * into one workspace it fits, on request, or into every workspace of a kind
 * with a rule (VAN-3112, rules.ts); nothing is installed by default. A workspace job's owner (or an admin) turns it on and sets
 * how it acts; a personal job names its people, and only each of them
 * turns it on for themselves, or an admin, whose act the history keeps as
 * theirs and for whom. The switch asks no one anything (VAN-3114).
 */
import { handBack } from './triage.ts';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberTeams } from '../auth/identity.ts';
import { isWorkspaceOwner, workspaceBySlug, type WorkspaceRow } from '../authz.ts';
import { badRequest, conflict, forbidden, notFound } from '../http.ts';
import { approveFirst } from '../templates/store.ts';
import { cronProblem } from '../worker/cron.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { rootOf, stateOf } from '../tracking/kinds.ts';
import { move } from '../tracking/write.ts';
import type { EventType } from '../tracking/state.ts';
import { ACTS, OUTSIDE, appendInstall, heldWorkspace, installById, INSTALLS, isOn, JOB_EVENTS, jobSettings, liveInstalls, STRONGEST, newInstallId, type Install, type JobSettings, type InstallData, type JobTrigger, type Settings } from './install.ts';
import { queueGrant } from './grant.ts';
import { queueShowcasePass } from './showcase-queue.ts';
import { queueIntakePass } from './intake-queue.ts';
import { takeWaiting, turnsSaved } from './fire.ts';
import { treeOf } from '../steering/rules.ts';
import { visibleInstall } from './view.ts';
import { jobTemplate, type JobTemplate } from './templates.ts';
import { checkValues, EVERY, templateFits, TIMES, type Values } from './fit.ts';
import { OWN } from './fence.ts';
import { BudgetSchema } from './budget.ts';
import { BACKGROUND_WRITERS } from '../journal/writers.ts';
import { can } from '../roles.ts';
import { shippedJob } from './shipped.ts';
import { REQUEST_DONE } from './answers.ts';

/** The most guidance an install keeps: a few paragraphs. */
export const GUIDANCE_MAX = 4_000;

export const TriggerSchema = z.discriminatedUnion('on', [
  z.object({ on: z.literal('journal') }).strict(),
  z.object({ on: z.literal('turns') }).strict(),
  z.object({ on: z.literal('item'), events: z.array(z.enum(JOB_EVENTS as [string, ...string[]])).min(1).optional(), kinds: z.array(z.string().min(1).max(20)).max(20).optional() }).strict(),
  z.object({ on: z.literal('schedule'), cron: z.string().min(1) }).strict(),
  z.object({ on: z.literal('nightly'), at: z.string(), each: z.boolean().optional() }).strict(),
  z.object({ on: z.literal('stale') }).strict(),
  z.object({ on: z.literal('plan') }).strict(),
  z.object({ on: z.literal('released') }).strict(),
  z.object({ on: z.literal('intake') }).strict(),
  z.object({ on: z.literal('showcase') }).strict(),
  z.object({ on: z.literal('triage'), itself: z.boolean().optional() }).strict(),
  z.object({ on: z.literal('review') }).strict(),
]);

export const SettingsSchema = z
  .object({
    acts: z.enum(ACTS).optional(),
    model: z.string().min(1).max(120).nullable().optional(),
    budget: BudgetSchema.nullable().optional(),
    guidance: z.string().max(GUIDANCE_MAX).optional(),
    trigger: TriggerSchema.optional(),
    /** How a triage install weighs a request from outside its space's team (VAN-3210). */
    outside: z.enum(OUTSIDE).optional(),
  })
  .strict();

/** Refuses `outside` on a job that is no triage agent: only triage weighs who asked. */
export function outsideFits(outside: unknown, trigger: JobTrigger, name: string): void {
  if (outside !== undefined && trigger.on !== 'triage') throw badRequest(`${name} is no triage agent, so it takes no outside: only triage weighs a request from outside the space's team (VAN-3210)`);
}
export type SettingsInput = z.output<typeof SettingsSchema>;

export const InstallSchema = SettingsSchema.extend({
  workspace: z.string().min(1),
  template: z.string().min(1),
  /** A personal job's people, by address. */
  people: z.array(z.string().min(3)).max(500).optional(),
  /** The request item it answers, by key. */
  request: z.string().min(1).optional(),
  /** Turns it on for whoever asked, in the same act as it resolves the request. */
  on: z.literal(true).optional(),
}).strict();
export type InstallInput = z.output<typeof InstallSchema>;

const ADMIN_ONLY = 'only whoever acts in the Jobs room installs, removes, or names who a job serves (VAN-3106, VAN-2034)';
export const requireAdmin = (p: Principal): void => {
  if (!can(p, 'jobs', 'act')) throw forbidden(ADMIN_ONLY);
};

/**
 * A trigger checked against the template: one that offers times runs at
 * the times each person picks (VAN-3112), so no other trigger is set for
 * it; a journal day and a night start only a personal job, and a schedule
 * needs a valid cron.
 */
export function triggerOf(t: z.output<typeof TriggerSchema> | undefined, template: Pick<JobTemplate, 'mode' | 'options' | 'each' | 'name'>): JobTrigger {
  const mode = template.mode;
  if (mode === 'live') {
    if (t) throw badRequest(`${template.name} is a live template: Sprout calls its tools for a person who is there, and nothing fires it, so it takes no trigger`);
    return { on: 'live' };
  }
  if (template.options.some((o) => o.name === TIMES || o.name === EVERY)) {
    if (t) throw badRequest(`${template.name} runs at the times each person picks; it takes no trigger`);
    return { on: 'times', each: template.each };
  }
  // A job Vantage ships fires on its own trigger unless its installer names another (VAN-3216).
  const shipped = t ? undefined : shippedJob(template.name);
  if (!t && shipped) t = TriggerSchema.parse(shipped.trigger);
  if (!t) return mode === 'personal' ? { on: 'journal' } : { on: 'item', events: ['created', 'moved'] };
  if (t.on === 'review') {
    if (mode !== 'workspace') throw badRequest("a sampled run starts only a space job: a space's reviewer grades its runs, never one for each person");
    return t;
  }
  if (t.on === 'journal') {
    if (mode !== 'personal') throw badRequest("a journal day starts only a personal job: it is one person's day");
    return t;
  }
  if (t.on === 'turns') {
    if (mode !== 'personal') throw badRequest("finished turns start only a personal job: they are one person's turns, written into their own journal");
    return t;
  }
  if (t.on === 'nightly') {
    if (mode !== 'personal') throw badRequest("a night starts only a personal job: it is one person's night, read in their own time zone");
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t.at)) throw badRequest(`at: ${t.at} is not a clock time; a night is HH:MM in each person's own time zone, such as 21:00`);
    return { on: 'nightly', at: t.at, ...((t.each ?? template.each) ? { each: true } : {}) };
  }
  if (t.on === 'stale') {
    if (mode !== 'workspace') throw badRequest("stale work starts only a space job: a change is judged once for the space, never once for each person");
    return t;
  }
  if (t.on === 'plan') {
    if (mode !== 'workspace') throw badRequest("a plan starts only a space job: its graph is read once for the space, never once for each person");
    return t;
  }
  if (t.on === 'triage') {
    if (mode !== 'workspace') throw badRequest("triage starts only a space job: a space has one triage agent, never one for each person");
    return { on: 'triage', itself: t.itself ?? false };
  }
  if (t.on === 'showcase') {
    if (mode !== 'workspace') throw badRequest('finished work starts only a space job: an item gets one showcase for the space, never one for each person');
    return t;
  }
  if (t.on === 'intake') {
    if (mode !== 'workspace') throw badRequest("requests from another hub start only a space job: each becomes the space's work once, never once for each person");
    return t;
  }
  if (t.on === 'released') {
    if (mode !== 'workspace') throw badRequest('released work starts only a space job: shipped work is closed once for the space, never once for each person');
    return t;
  }
  if (t.on === 'schedule') {
    const cron = t.cron.trim();
    const problem = cronProblem(cron);
    if (problem) throw badRequest(`cron: ${problem}; a schedule is five fields in the estate's time zone, such as "0 9 * * 1" for Mondays at nine`);
    return { on: 'schedule', cron };
  }
  return { on: 'item', events: (t.events ?? ['created', 'moved']) as EventType[], ...(t.kinds?.length ? { kinds: t.kinds.map((k) => k.toUpperCase()) } : {}) };
}

/** A model the admin allows, or the word `strongest` once the estate names one; null runs the template's own. */
async function modelOf(ctx: AppContext, orgId: string, model: string | null | undefined): Promise<string | null | undefined> {
  if (model === undefined || model === null) return model;
  const { models, strongest } = await jobSettings(ctx.db, orgId);
  if (model === STRONGEST) {
    if (!strongest) throw badRequest('the estate names no strongest model yet: whoever acts in the Jobs room names it, at Admin, Jobs, or with PUT /api/v1/jobs/settings and {"strongest": "<model>"}');
    return model;
  }
  if (!models.includes(model)) throw badRequest(`model ${model} is not one an admin allows for jobs; ${models.length ? `they allow ${models.join(', ')}` : 'none is allowed yet, so a job runs its template\'s own'}`);
  return model;
}

/** The template, as the runtime last told of it. */
export async function templateOf(ctx: AppContext, p: Principal, name: string): Promise<JobTemplate> {
  const template = await jobTemplate(ctx, p, name);
  if (!template) throw notFound(`template ${name} (an agent template the runtime runs as a space or personal job, or live)`);
  return template;
}

/** Whether a person opens a workspace: its owner, or a grant to them, a team of theirs, or the whole organization. */
export async function opens(ctx: AppContext, ws: WorkspaceRow, userId: string): Promise<boolean> {
  if (ws.owner_user_id === userId) return true;
  if (ws.kind !== 'team') return false;
  const teams = await memberTeams(ctx.db, userId, ws.org_id);
  const r = await ctx.db.query(
    "select 1 from grants where workspace_id = $1 and ((subject_kind = 'org' and subject_id = $2) or (subject_kind = 'user' and subject_id = $3) or (subject_kind = 'team' and subject_id = any($4::text[]))) limit 1",
    [ws.id, ws.org_id, userId, teams],
  );
  return r.length > 0;
}

/** People by address, each one who opens the workspace. A personal workspace serves its owner alone. */
async function peopleOf(ctx: AppContext, ws: WorkspaceRow, addresses: readonly string[]): Promise<string[]> {
  const wanted = [...new Set(addresses.map((a) => a.trim().toLowerCase()))];
  if (!wanted.length) return [];
  const rows = await ctx.db.query<{ id: string; address: string }>('select id, lower(email) as address from users where org_id = $1 and lower(email) = any($2::text[]) and disabled_at is null', [ws.org_id, wanted]);
  const missing = wanted.filter((a) => !rows.some((r) => r.address === a));
  if (missing.length) throw badRequest(`no one signs in here as ${missing.join(', ')}`);
  for (const r of rows) if (!(await opens(ctx, ws, r.id))) throw badRequest(`${r.address} does not open ${ws.slug}; ${ws.kind === 'personal' ? 'a personal space serves its owner alone' : 'share it with them first'}`);
  return rows.map((r) => r.id);
}

export async function liveWorkspace(ctx: AppContext, orgId: string, slug: string): Promise<WorkspaceRow> {
  const ws = await workspaceBySlug(ctx.db, orgId, slug);
  if (!ws) throw notFound(`space ${slug}`);
  if (ws.disabled_at) throw conflict(`${slug} is archived; restore it before installing a job there`);
  return ws;
}

/** The open request item an install answers, checked before anything is made. */
export async function requestOf(ctx: AppContext, p: Principal, key: string): Promise<Found> {
  const f = await findItem(ctx, p, key);
  if (rootOf(f.kind.definition) !== 'request') throw badRequest(`${f.item.key} is not a request; an install answers a request item, or none`);
  if (!stateOf(f.kind.definition, REQUEST_DONE)) throw badRequest(`${f.item.key}'s kind has no ${REQUEST_DONE} state to move it to`);
  if (f.item.state === REQUEST_DONE) throw conflict(`${f.item.key} is already ${REQUEST_DONE}`);
  return f;
}

/**
 * Installs a template into one workspace, off. With a request, the request
 * is resolved in the same act, so approving it is installing it; a
 * request that cannot move leaves nothing installed.
 */
export async function installJob(ctx: AppContext, p: Principal, input: InstallInput): Promise<Install> {
  requireAdmin(p);
  const ws = await liveWorkspace(ctx, p.orgId, input.workspace);
  const template = await templateOf(ctx, p, input.template);
  const request = input.request ? (await requestOf(ctx, p, input.request)).item.key : null;
  const made = await installInto(ctx, p, ws, template, input, { request });
  if (request) {
    const moved = await move(ctx, p, request, { to: REQUEST_DONE, note: `Installed as ${INSTALLS}/${made.id} in ${ws.slug}.` }, `install:${made.id}`).catch(async (err: unknown) => {
      // The request could not move: the install it answers goes too, so approving stays one act.
      await removeInstall(ctx, p, made.id);
      throw err;
    });
    ctx.log.info('jobs.install.request', { install: made.id, request, status: moved.status });
  }
  await approveFirst(ctx, p, template.name);
  return made;
}

/** How one install is made: from a request, or by a rule for every workspace of a kind. */
export interface Made {
  readonly request?: string | null;
  readonly rule?: string;
}

/** Installs a template into one workspace it fits, off. The rules' installs and an admin's own go through here. */
export async function installInto(ctx: AppContext, p: Principal, ws: WorkspaceRow, template: JobTemplate, input: SettingsInput & { readonly people?: readonly string[] | undefined }, made: Made = {}): Promise<Install> {
  if (!templateFits(template.fits, ws, await treeOf(ctx.db, p.orgId))) throw badRequest(`${template.name} fits ${template.fits.join(', ')}; ${ws.slug} is none of them (VAN-3112)`);
  const mode = template.mode;
  if (mode === 'live') {
    if (template.covers !== 'workspace') throw badRequest(`${template.name} names a person's own tools: a Platform admin switches it on for the whole organization, and it is installed in no space (ORC-0067)`);
    if (input.people?.length) throw badRequest(`${template.name} is a live template: it names no people, and covers each person who belongs to ${ws.slug}`);
    if (input.acts !== undefined || input.model != null || input.budget != null || input.guidance) throw badRequest(`${template.name} is a live template: it runs no agent of its own, so it takes no acts, model, budget, or guidance`);
  }
  if (mode === 'workspace' && input.people?.length) throw badRequest(`${template.name} is a space job: it works for no one person, so it names no people`);
  const people = mode === 'personal' ? await peopleOf(ctx, ws, input.people?.length ? input.people : ws.kind === 'personal' ? [await addressOf(ctx, ws.owner_user_id)] : []) : [];
  if (mode === 'personal' && !people.length) throw badRequest(`${template.name} is a personal job: name the people it serves (people), each of whom turns it on for themselves`);
  // A template that names the strongest model runs on whichever one the estate names at each run.
  const settings: Settings = { acts: input.acts ?? 'suggest', model: (await modelOf(ctx, p.orgId, input.model ?? (template.model === STRONGEST ? STRONGEST : undefined))) ?? null, budget: input.budget ?? null, guidance: input.guidance ?? '', trigger: triggerOf(input.trigger, template), outside: input.outside ?? 'strict' };
  outsideFits(input.outside, settings.trigger, template.name);
  const request = made.request ?? null;
  const id = newInstallId();
  const installed = await ctx.db.transaction(async (tx) => {
    const there = await tx.query('select id from job_installs where workspace_id = $1 and template = $2 and removed_at is null for update', [ws.id, template.name]);
    if (there.length) throw conflict(`${template.name} is already installed in ${ws.slug}; change that install's settings instead`);
    return appendInstall(tx, p.orgId, id, undefined, { type: 'installed', workspaceId: ws.id, template: template.name, mode, people, request, rule: made.rule ?? null, options: template.options, fence: template.fence, after: template.after, ...settings }, p);
  });
  ctx.log.info('jobs.installed', { install: id, template: template.name, workspace: ws.slug, mode, people: people.length, rule: made.rule ?? null });
  return installed;
}

async function addressOf(ctx: AppContext, userId: string | null): Promise<string> {
  if (!userId) return '';
  return (await ctx.db.query<{ address: string | null }>('select lower(email) as address from users where id = $1', [userId]))[0]?.address ?? '';
}

/** One install, with its workspace, under a lock for a change. */
export async function forChange(tx: AppContext['db'], orgId: string, id: string): Promise<{ install: Install; ws: WorkspaceRow }> {
  const install = await installById(tx, orgId, id, true);
  if (!install || install.removedAt) throw notFound(`install ${id}`);
  const ws = (await tx.query<WorkspaceRow>('select * from workspaces where id = $1', [install.workspaceId]))[0]!;
  return { install, ws };
}

/** Takes an install out: it fires no more, and its agent no longer reaches the workspace through it. */
export async function removeInstall(ctx: AppContext, p: Principal, id: string): Promise<Install> {
  requireAdmin(p);
  const removed = await ctx.db.transaction(async (tx) => {
    const { install } = await forChange(tx, p.orgId, id);
    return appendInstall(tx, p.orgId, id, install, { type: 'removed' }, p);
  });
  await leaves(ctx, removed, 'was removed from this space');
  return removed;
}

/** When the space's triage agent stops, what waits on it comes back to people (VAN-3134). */
async function leaves(ctx: AppContext, before: Install, why: string, after?: Install): Promise<void> {
  if (before.trigger.on !== 'triage' || (after && after.trigger.on === 'triage' && isOn(after))) return;
  await handBack(ctx.db, before.orgId, before.workspaceId, 'triage', why);
}

/**
 * Changes how an install acts. Its workspace's owner, or an admin, sets
 * how it acts, its model, its budget, its guidance, and how a triage agent
 * weighs an outside request; only an admin
 * changes what fires it and whom it serves.
 */
export async function changeInstall(ctx: AppContext, p: Principal, id: string, input: SettingsInput & { readonly people?: readonly string[] | undefined }): Promise<Install> {
  if ((input.trigger !== undefined || input.people !== undefined) && !can(p, 'jobs', 'act')) throw forbidden('only whoever acts in the Jobs room changes what fires a job and whom it serves; its space owner sets how it acts, its model, its budget, and its guidance');
  const model = await modelOf(ctx, p.orgId, input.model);
  let was: Install | undefined;
  const changed = await ctx.db.transaction(async (tx) => {
    const { install, ws } = await forChange(tx, p.orgId, id);
    was = install;
    if (!isWorkspaceOwner(p, ws) && !can(p, 'jobs', 'act')) throw forbidden(`only ${ws.slug}'s owner or whoever acts in the Jobs room changes its jobs`);
    if (install.mode === 'live') throw badRequest(`${install.template} is a live template: it has no settings to change. Turn it on or off, or remove it`);
    let at = install;
    const terms: Partial<Settings> = {
      ...(input.acts !== undefined && input.acts !== at.acts ? { acts: input.acts } : {}),
      ...(model !== undefined && model !== at.model ? { model } : {}),
      ...(input.budget !== undefined && JSON.stringify(input.budget) !== JSON.stringify(at.budget) ? { budget: input.budget } : {}),
      ...(input.guidance !== undefined && input.guidance !== at.guidance ? { guidance: input.guidance } : {}),
      ...(input.trigger !== undefined ? { trigger: triggerOf(input.trigger, { name: at.template, mode: at.mode, options: at.options, each: 'each' in at.trigger && at.trigger.each === true }) } : {}),
      ...(input.outside !== undefined && input.outside !== at.outside ? { outside: input.outside } : {}),
    };
    outsideFits(input.outside, terms.trigger ?? at.trigger, at.template);
    if (Object.keys(terms).length) at = await appendInstall(tx, p.orgId, id, at, { type: 'changed', ...terms }, p);
    if (input.people !== undefined) {
      if (at.mode !== 'personal') throw badRequest('a space job names no people');
      const want = await peopleOf({ ...ctx, db: tx }, ws, input.people);
      if (!want.length) throw badRequest('a personal job names at least one person; remove the install to stop it for everyone');
      const add = want.filter((u) => !at.people.some((x) => x.user === u));
      const remove = at.people.map((x) => x.user).filter((u) => !want.includes(u));
      if (add.length || remove.length) at = await appendInstall(tx, p.orgId, id, at, { type: 'named', add, remove }, p);
    }
    return at;
  });
  if (was) await leaves(ctx, was, 'no longer triages here', changed);
  // Set to triage, or to triage by itself, a triage agent takes up the requests already waiting.
  if (was && isOn(changed) && changed.trigger.on === 'triage' && !(was.trigger.on === 'triage' && (was.trigger.itself || !changed.trigger.itself))) await takeWaiting(ctx.db, p.orgId, id);
  return changed;
}

/**
 * Turns a job on or off. A workspace job is its workspace owner's switch,
 * or an admin's. A personal job is each named person's own; an admin may
 * flip it for any of them. The switch asks no one anything (VAN-3114): a
 * personal job turned on asks the runtime whether it holds its person's
 * grant, and the person's own visit passes them when it does not.
 */
export async function switchInstall(ctx: AppContext, p: Principal, id: string, on: boolean, person?: string): Promise<Install> {
  const found = await visibleInstall(ctx, p, id);
  if (found.mode === 'personal') {
    const userId = person ? await userByAddress(ctx, p.orgId, person) : p.userId;
    if (userId !== p.userId && !can(p, 'jobs', 'act')) throw forbidden('only the person a personal job serves turns it on or off for themselves, or whoever acts in the Jobs room');
    if (!found.people.some((x) => x.user === userId)) throw forbidden(`${found.template} in this space does not name ${person ?? 'you'}; a Platform admin names whom it serves`);
    const flipped = await flip(ctx, p, id, on, userId);
    if (on) await queueGrant(ctx, ctx.db, p.orgId, userId);
    // Turned on, a job on finished turns takes up the turns already waiting, with no new turn to wake it.
    if (on && flipped.trigger.on === 'turns') await turnsSaved(ctx, p.orgId, userId);
    return flipped;
  }
  if (person) throw badRequest('a space job is on or off for the whole space; it takes no person');
  const flipped = await flip(ctx, p, id, on);
  if (!on) await leaves(ctx, found, 'was turned off', flipped);
  // Turned on, a job on finished work takes up what its workspace already owes, with no item write to wake it.
  if (on && flipped.trigger.on === 'showcase') await queueShowcasePass(ctx.db, p.orgId, new Date());
  // Turned on, a job on intake takes up the requests already waiting, with no new read to wake it.
  if (on && flipped.trigger.on === 'intake') await queueIntakePass(ctx.db, p.orgId);
  // Turned on, a triage agent takes up the requests already waiting, with no new event to wake it.
  if (on && flipped.trigger.on === 'triage') await takeWaiting(ctx.db, p.orgId, id);
  return flipped;
}

/** Records the switch, checked again under the lock. */
async function flip(ctx: AppContext, p: Principal, id: string, on: boolean, person?: string): Promise<Install> {
  return ctx.db.transaction(async (tx) => {
    const { install, ws } = await forChange(tx, p.orgId, id);
    if (install.mode !== 'personal') {
      if (!isWorkspaceOwner(p, ws) && !can(p, 'jobs', 'act')) throw forbidden(`only ${ws.slug}'s owner or whoever acts in the Jobs room turns its ${install.mode === 'live' ? "tools for Sprout" : 'space jobs'} on or off`);
      if ((install.onBy !== null) === on) return install;
      return appendInstall(tx, p.orgId, id, install, { type: 'switched', on }, p);
    }
    const x = install.people.find((y) => y.user === person);
    if (!x) throw forbidden(`${install.template} does not name that person`);
    if (x.on === on) return install;
    // A job fenced to its person's own space moves journal passages for them, so turning it on lets background runs write their journals (VAN-2024, VAN-2018).
    if (on && install.fence === OWN) {
      await tx.query(
        "update workspaces w set settings = w.settings || jsonb_build_object($3::text, 'on') where w.org_id = $1 and w.owner_user_id = $2 and w.disabled_at is null and (w.kind = 'personal' or w.area_of is not null)",
        [p.orgId, person, BACKGROUND_WRITERS],
      );
    }
    return appendInstall(tx, p.orgId, id, install, { type: 'switched', on, person: person! } satisfies InstallData, p);
  });
}

/**
 * Picks values for a job's settings (VAN-3112): a personal job's person
 * their own, or an admin for them; a workspace job's owner, or an admin,
 * for the workspace.
 */
export async function setValues(ctx: AppContext, p: Principal, id: string, values: Values, person?: string): Promise<Install> {
  const found = await visibleInstall(ctx, p, id);
  const problem = checkValues(found.options, values);
  if (problem) throw badRequest(problem);
  const userId = found.mode === 'personal' ? (person ? await userByAddress(ctx, p.orgId, person) : p.userId) : undefined;
  if (found.mode !== 'personal' && person) throw badRequest('a space job holds one set of values for the space; it takes no person');
  if (userId !== undefined && userId !== p.userId && !can(p, 'jobs', 'act')) throw forbidden('only the person a personal job serves picks its values, or whoever acts in the Jobs room');
  return ctx.db.transaction(async (tx) => {
    const { install, ws } = await forChange(tx, p.orgId, id);
    if (userId === undefined) {
      if (!isWorkspaceOwner(p, ws) && !can(p, 'jobs', 'act')) throw forbidden(`only ${ws.slug}'s owner or whoever acts in the Jobs room picks its space jobs' values`);
      return appendInstall(tx, p.orgId, id, install, { type: 'valued', values: { ...install.values, ...values } }, p);
    }
    if (!install.people.some((x) => x.user === userId)) throw forbidden(`${install.template} does not name ${person ?? 'you'}; a Platform admin names whom it serves`);
    // A pick of one setting keeps the others the person picked.
    return appendInstall(tx, p.orgId, id, install, { type: 'valued', values: { ...install.people.find((x) => x.user === userId)?.values, ...values }, person: userId }, p);
  });
}

export async function userByAddress(ctx: AppContext, orgId: string, address: string): Promise<string> {
  const r = await ctx.db.query<{ id: string }>('select id from users where org_id = $1 and lower(email) = $2', [orgId, address.trim().toLowerCase()]);
  if (!r[0]) throw badRequest(`no one signs in here as ${address}`);
  return r[0].id;
}

/** Stops every job in a workspace at once, or lets them run again: its owner's switch, or an admin's. */
export async function holdWorkspace(ctx: AppContext, p: Principal, slug: string, held: boolean): Promise<{ readonly held: boolean }> {
  const ws = await workspaceBySlug(ctx.db, p.orgId, slug);
  if (!ws) throw notFound(`space ${slug}`);
  if (!isWorkspaceOwner(p, ws) && !can(p, 'jobs', 'act')) throw forbidden(`only ${slug}'s owner or whoever acts in the Jobs room stops its jobs`);
  if (held) await ctx.db.query('insert into job_holds (workspace_id, org_id, held_by) values ($1, $2, $3) on conflict (workspace_id) do nothing', [ws.id, p.orgId, p.userId]);
  else await ctx.db.query('delete from job_holds where workspace_id = $1', [ws.id]);
  // Its jobs run again: a triage agent takes up what was filed while they were stopped.
  if (!held) for (const i of await liveInstalls(ctx.db, p.orgId, ws.id)) if (i.trigger.on === 'triage' && isOn(i)) await takeWaiting(ctx.db, p.orgId, i.id);
  ctx.log.info('jobs.hold', { workspace: slug, held });
  return { held: (await heldWorkspace(ctx.db, ws.id)) !== undefined };
}

export const JobSettingsSchema = z.object({ models: z.array(z.string().min(1).max(120)).max(50).optional(), strongest: z.string().trim().min(1).max(120).nullable().optional(), cap: z.number().min(0).max(10_000_000).nullable().optional(), shareScores: z.boolean().optional() }).strict();

/** Sets the models a job may pick, the model the estate names as its strongest, and the organization's monthly cap on what jobs spend: an admin's. */
export async function putJobSettings(ctx: AppContext, p: Principal, input: z.output<typeof JobSettingsSchema>): Promise<JobSettings> {
  requireAdmin(p);
  const now = await jobSettings(ctx.db, p.orgId);
  const models = input.models ? [...new Set(input.models.map((m) => m.trim()).filter(Boolean))] : now.models;
  const strongest = input.strongest === undefined ? now.strongest : input.strongest;
  if (!strongest && now.strongest) {
    // An install that names the strongest model has no other to run on.
    const using = await ctx.db.query<{ id: string }>('select id from job_installs where org_id = $1 and removed_at is null and model = $2', [p.orgId, STRONGEST]);
    if (using.length) throw badRequest(`${using.length} ${using.length === 1 ? 'install runs' : 'installs run'} on the strongest model; name another model as strongest, never none`);
  }
  const cap = input.cap === undefined ? now.cap : input.cap;
  const shareScores = input.shareScores ?? now.shareScores;
  await ctx.db.query('insert into job_settings (org_id, models, strongest, cap, share_scores, set_by, set_at) values ($1, $2, $3, $4, $5, $6, now()) on conflict (org_id) do update set models = excluded.models, strongest = excluded.strongest, cap = excluded.cap, share_scores = excluded.share_scores, set_by = excluded.set_by, set_at = now()', [p.orgId, models, strongest, cap, shareScores, p.userId]);
  ctx.log.info('jobs.settings', { models: models.length, strongest, cap, shareScores });
  return { models, strongest, cap, shareScores };
}
