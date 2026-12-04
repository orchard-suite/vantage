/**
 * The acts on job installs (VAN-3106). An org admin installs a job template
 * into one workspace it fits, on request, or into every workspace of a kind
 * with a rule (VAN-3112, rules.ts); nothing is installed by default. A workspace job's owner (or an admin) turns it on and sets
 * how it acts; a personal job names its people, and only each of them
 * turns it on for themselves, or an admin, whose act the history keeps as
 * theirs and for whom. A person whose job acts as them passes through the
 * runtime's consent page first and is on only once it granted.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberTeams } from '../auth/identity.ts';
import { isWorkspaceOwner, workspaceBySlug, type WorkspaceRow } from '../authz.ts';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../http.ts';
import { cronProblem } from '../worker/cron.ts';
import { findItem } from '../tracking/access.ts';
import { rootOf, stateOf } from '../tracking/kinds.ts';
import { move } from '../tracking/write.ts';
import type { EventType } from '../tracking/state.ts';
import { ACTS, appendInstall, heldWorkspace, installById, INSTALLS, JOB_EVENTS, jobSettings, newInstallId, type Install, type InstallData, type JobTrigger, type Settings } from './install.ts';
import { jobRunner } from './runner.ts';
import { visibleInstall } from './view.ts';
import { jobTemplate, type JobTemplate } from './templates.ts';
import { checkValues, templateFits, TIMES, type Values } from './fit.ts';
import { OWN } from './fence.ts';
import { BACKGROUND_WRITERS } from '../journal/writers.ts';

/** The state a request an install answers moves to. */
export const REQUEST_DONE = 'accepted';
/** The most guidance an install keeps: a few paragraphs. */
export const GUIDANCE_MAX = 4_000;

export const TriggerSchema = z.discriminatedUnion('on', [
  z.object({ on: z.literal('journal') }).strict(),
  z.object({ on: z.literal('item'), events: z.array(z.enum(JOB_EVENTS as [string, ...string[]])).min(1).optional(), kinds: z.array(z.string().min(1).max(20)).max(20).optional() }).strict(),
  z.object({ on: z.literal('schedule'), cron: z.string().min(1) }).strict(),
  z.object({ on: z.literal('stale') }).strict(),
]);

export const SettingsSchema = z
  .object({
    acts: z.enum(ACTS).optional(),
    model: z.string().min(1).max(120).nullable().optional(),
    budget: z.number().min(0).max(1_000_000).nullable().optional(),
    guidance: z.string().max(GUIDANCE_MAX).optional(),
    trigger: TriggerSchema.optional(),
  })
  .strict();
export type SettingsInput = z.output<typeof SettingsSchema>;

export const InstallSchema = SettingsSchema.extend({
  workspace: z.string().min(1),
  template: z.string().min(1),
  /** A personal job's people, by address. */
  people: z.array(z.string().min(3)).max(500).optional(),
  /** The request item it answers, by key. */
  request: z.string().min(1).optional(),
}).strict();
export type InstallInput = z.output<typeof InstallSchema>;

const ADMIN_ONLY = 'only an org admin installs, removes, or names who a job serves (VAN-3106)';
const requireAdmin = (p: Principal): void => {
  if (!p.admin) throw forbidden(ADMIN_ONLY);
};

/**
 * A trigger checked against the template: one that offers times runs at
 * the times each person picks (VAN-3112), so no other trigger is set for
 * it; a journal day starts only a personal job, and a schedule needs a
 * valid cron.
 */
export function triggerOf(t: z.output<typeof TriggerSchema> | undefined, template: Pick<JobTemplate, 'mode' | 'options' | 'each' | 'name'>): JobTrigger {
  const mode = template.mode;
  if (template.options.some((o) => o.name === TIMES)) {
    if (t) throw badRequest(`${template.name} runs at the times each person picks; it takes no trigger`);
    return { on: 'times', each: template.each };
  }
  if (!t) return mode === 'personal' ? { on: 'journal' } : { on: 'item', events: ['created', 'moved'] };
  if (t.on === 'journal') {
    if (mode !== 'personal') throw badRequest("a journal day starts only a personal job: it is one person's day");
    return t;
  }
  if (t.on === 'stale') {
    if (mode !== 'workspace') throw badRequest("stale work starts only a workspace job: a change is judged once for the workspace, never once for each person");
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

/** A model the admin allows; null runs the template's own. */
async function modelOf(ctx: AppContext, orgId: string, model: string | null | undefined): Promise<string | null | undefined> {
  if (model === undefined || model === null) return model;
  const { models } = await jobSettings(ctx.db, orgId);
  if (!models.includes(model)) throw badRequest(`model ${model} is not one an admin allows for jobs; ${models.length ? `they allow ${models.join(', ')}` : 'none is allowed yet, so a job runs its template\'s own'}`);
  return model;
}

/** The template, read again from the catalog. */
export async function templateOf(ctx: AppContext, p: Principal, name: string): Promise<JobTemplate> {
  const read = await jobTemplate(ctx, p, name);
  if (!read) throw new HttpError(503, 'this hub reads no catalog (CATALOG_ASK), so it has no job templates to install');
  if (read.error) throw new HttpError(502, `The catalog did not answer: ${read.error}`);
  if (!read.template) throw notFound(`job template ${name} (a catalog agent_template that runs as a workspace or personal job)`);
  return read.template;
}

/** Whether a person opens a workspace: its owner, or a grant to them, a team of theirs, or the whole organization. */
async function opens(ctx: AppContext, ws: WorkspaceRow, userId: string): Promise<boolean> {
  if (ws.owner_user_id === userId) return true;
  if (ws.kind !== 'team') return false;
  const teams = await memberTeams(ctx.db, userId);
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
  for (const r of rows) if (!(await opens(ctx, ws, r.id))) throw badRequest(`${r.address} does not open ${ws.slug}; ${ws.kind === 'personal' ? 'a personal workspace serves its owner alone' : 'share it with them first'}`);
  return rows.map((r) => r.id);
}

async function liveWorkspace(ctx: AppContext, orgId: string, slug: string): Promise<WorkspaceRow> {
  const ws = await workspaceBySlug(ctx.db, orgId, slug);
  if (!ws) throw notFound(`workspace ${slug}`);
  if (ws.disabled_at) throw conflict(`${slug} is archived; restore it before installing a job there`);
  return ws;
}

/** The open request item an install answers, checked before anything is made. */
async function requestOf(ctx: AppContext, p: Principal, key: string): Promise<string> {
  const f = await findItem(ctx, p, key);
  if (rootOf(f.kind.definition) !== 'request') throw badRequest(`${f.item.key} is not a request; an install answers a request item, or none`);
  if (!stateOf(f.kind.definition, REQUEST_DONE)) throw badRequest(`${f.item.key}'s kind has no ${REQUEST_DONE} state to move it to`);
  if (f.item.state === REQUEST_DONE) throw conflict(`${f.item.key} is already ${REQUEST_DONE}`);
  return f.item.key;
}

/**
 * Installs a template into one workspace, off. With a request, the request
 * moves to accepted in the same act, so approving it is installing it; a
 * request that cannot move leaves nothing installed.
 */
export async function installJob(ctx: AppContext, p: Principal, input: InstallInput): Promise<Install> {
  requireAdmin(p);
  const ws = await liveWorkspace(ctx, p.orgId, input.workspace);
  const template = await templateOf(ctx, p, input.template);
  const request = input.request ? await requestOf(ctx, p, input.request) : null;
  const made = await installInto(ctx, p, ws, template, input, { request });
  if (request) {
    const moved = await move(ctx, p, request, { to: REQUEST_DONE, note: `Installed as ${INSTALLS}/${made.id} in ${ws.slug}.` }, `install:${made.id}`).catch(async (err: unknown) => {
      // The request could not move: the install it answers goes too, so approving stays one act.
      await removeInstall(ctx, p, made.id);
      throw err;
    });
    ctx.log.info('jobs.install.request', { install: made.id, request, status: moved.status });
  }
  return made;
}

/** How one install is made: from a request, or by a rule for every workspace of a kind. */
export interface Made {
  readonly request?: string | null;
  readonly rule?: string;
}

/** Installs a template into one workspace it fits, off. The rules' installs and an admin's own go through here. */
export async function installInto(ctx: AppContext, p: Principal, ws: WorkspaceRow, template: JobTemplate, input: SettingsInput & { readonly people?: readonly string[] | undefined }, made: Made = {}): Promise<Install> {
  if (!templateFits(template.fits, ws)) throw badRequest(`${template.name} fits ${template.fits.join(', ')}; ${ws.slug} is none of them (VAN-3112)`);
  const mode = template.mode;
  if (mode === 'workspace' && input.people?.length) throw badRequest(`${template.name} is a workspace job: it works for no one person, so it names no people`);
  const people = mode === 'personal' ? await peopleOf(ctx, ws, input.people?.length ? input.people : ws.kind === 'personal' ? [await addressOf(ctx, ws.owner_user_id)] : []) : [];
  if (mode === 'personal' && !people.length) throw badRequest(`${template.name} is a personal job: name the people it serves (people), each of whom turns it on for themselves`);
  const settings: Settings = { acts: input.acts ?? 'suggest', model: (await modelOf(ctx, p.orgId, input.model)) ?? null, budget: input.budget ?? null, guidance: input.guidance ?? '', trigger: triggerOf(input.trigger, template) };
  const request = made.request ?? null;
  const id = newInstallId();
  const installed = await ctx.db.transaction(async (tx) => {
    const there = await tx.query('select id from job_installs where workspace_id = $1 and template = $2 and removed_at is null for update', [ws.id, template.name]);
    if (there.length) throw conflict(`${template.name} is already installed in ${ws.slug}; change that install's settings instead`);
    return appendInstall(tx, p.orgId, id, undefined, { type: 'installed', workspaceId: ws.id, template: template.name, mode, people, request, rule: made.rule ?? null, options: template.options, fence: template.fence, ...settings }, p);
  });
  ctx.log.info('jobs.installed', { install: id, template: template.name, workspace: ws.slug, mode, people: people.length, rule: made.rule ?? null });
  return installed;
}

async function addressOf(ctx: AppContext, userId: string | null): Promise<string> {
  if (!userId) return '';
  return (await ctx.db.query<{ address: string | null }>('select lower(email) as address from users where id = $1', [userId]))[0]?.address ?? '';
}

/** One install, with its workspace, under a lock for a change. */
async function forChange(tx: AppContext['db'], orgId: string, id: string): Promise<{ install: Install; ws: WorkspaceRow }> {
  const install = await installById(tx, orgId, id, true);
  if (!install || install.removedAt) throw notFound(`install ${id}`);
  const ws = (await tx.query<WorkspaceRow>('select * from workspaces where id = $1', [install.workspaceId]))[0]!;
  return { install, ws };
}

/** Takes an install out: it fires no more, and its agent no longer reaches the workspace through it. */
export async function removeInstall(ctx: AppContext, p: Principal, id: string): Promise<Install> {
  requireAdmin(p);
  return ctx.db.transaction(async (tx) => {
    const { install } = await forChange(tx, p.orgId, id);
    return appendInstall(tx, p.orgId, id, install, { type: 'removed' }, p);
  });
}

/**
 * Changes how an install acts. Its workspace's owner, or an admin, sets
 * how it acts, its model, its budget, and its guidance; only an admin
 * changes what fires it and whom it serves.
 */
export async function changeInstall(ctx: AppContext, p: Principal, id: string, input: SettingsInput & { readonly people?: readonly string[] | undefined }): Promise<Install> {
  if ((input.trigger !== undefined || input.people !== undefined) && !p.admin) throw forbidden('only an org admin changes what fires a job and whom it serves; its workspace owner sets how it acts, its model, its budget, and its guidance');
  const model = await modelOf(ctx, p.orgId, input.model);
  return ctx.db.transaction(async (tx) => {
    const { install, ws } = await forChange(tx, p.orgId, id);
    if (!isWorkspaceOwner(p, ws)) throw forbidden(`only ${ws.slug}'s owner or an org admin changes its jobs`);
    let at = install;
    const terms: Partial<Settings> = {
      ...(input.acts !== undefined && input.acts !== at.acts ? { acts: input.acts } : {}),
      ...(model !== undefined && model !== at.model ? { model } : {}),
      ...(input.budget !== undefined && input.budget !== at.budget ? { budget: input.budget } : {}),
      ...(input.guidance !== undefined && input.guidance !== at.guidance ? { guidance: input.guidance } : {}),
      ...(input.trigger !== undefined ? { trigger: triggerOf(input.trigger, { name: at.template, mode: at.mode, options: at.options, each: false }) } : {}),
    };
    if (Object.keys(terms).length) at = await appendInstall(tx, p.orgId, id, at, { type: 'changed', ...terms }, p);
    if (input.people !== undefined) {
      if (at.mode !== 'personal') throw badRequest('a workspace job names no people');
      const want = await peopleOf({ ...ctx, db: tx }, ws, input.people);
      if (!want.length) throw badRequest('a personal job names at least one person; remove the install to stop it for everyone');
      const add = want.filter((u) => !at.people.some((x) => x.user === u));
      const remove = at.people.map((x) => x.user).filter((u) => !want.includes(u));
      if (add.length || remove.length) at = await appendInstall(tx, p.orgId, id, at, { type: 'named', add, remove }, p);
    }
    return at;
  });
}

/** What turning a job on answers: it is on, or the person goes to the runtime's consent page first. */
export type Switched = { readonly install: Install } | { readonly consent: string };

/**
 * Turns a job on or off. A workspace job is its workspace owner's switch,
 * or an admin's. A personal job is each named person's own; an admin may
 * flip it for any of them. A person turning on a job that acts as them is
 * sent through the runtime's consent page, and the job is on only once it
 * answers granted (`consented`).
 */
export async function switchInstall(ctx: AppContext, p: Principal, id: string, on: boolean, person?: string): Promise<Switched> {
  const found = await visibleInstall(ctx, p, id);
  if (found.mode === 'personal') {
    const userId = person ? await userByAddress(ctx, p.orgId, person) : p.userId;
    if (userId !== p.userId && !p.admin) throw forbidden('only the person a personal job serves turns it on or off for themselves, or an org admin');
    if (!found.people.some((x) => x.user === userId)) throw forbidden(`${found.template} in this workspace does not name ${person ?? 'you'}; an org admin names whom it serves`);
    // A person's agent gets the same page to hand them: a job turned on with no grant runs and is refused at its first call.
    if (on && userId === p.userId) {
      const consent = await consentUrl(ctx, p, found);
      if (consent) return { consent };
    }
    return { install: await flip(ctx, p, id, on, userId) };
  }
  if (person) throw badRequest('a workspace job is on or off for the whole workspace; it takes no person');
  return { install: await flip(ctx, p, id, on) };
}

/** Records the switch, checked again under the lock. */
async function flip(ctx: AppContext, p: Principal, id: string, on: boolean, person?: string): Promise<Install> {
  return ctx.db.transaction(async (tx) => {
    const { install, ws } = await forChange(tx, p.orgId, id);
    if (install.mode === 'workspace') {
      if (!isWorkspaceOwner(p, ws)) throw forbidden(`only ${ws.slug}'s owner or an org admin turns its workspace jobs on or off`);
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
  if (found.mode === 'workspace' && person) throw badRequest('a workspace job holds one set of values for the workspace; it takes no person');
  if (userId !== undefined && userId !== p.userId && !p.admin) throw forbidden('only the person a personal job serves picks its values, or an org admin');
  return ctx.db.transaction(async (tx) => {
    const { install, ws } = await forChange(tx, p.orgId, id);
    if (userId === undefined) {
      if (!isWorkspaceOwner(p, ws)) throw forbidden(`only ${ws.slug}'s owner or an org admin picks its workspace jobs' values`);
      return appendInstall(tx, p.orgId, id, install, { type: 'valued', values }, p);
    }
    if (!install.people.some((x) => x.user === userId)) throw forbidden(`${install.template} does not name ${person ?? 'you'}; an org admin names whom it serves`);
    return appendInstall(tx, p.orgId, id, install, { type: 'valued', values, person: userId }, p);
  });
}

export async function userByAddress(ctx: AppContext, orgId: string, address: string): Promise<string> {
  const r = await ctx.db.query<{ id: string }>('select id from users where org_id = $1 and lower(email) = $2', [orgId, address.trim().toLowerCase()]);
  if (!r[0]) throw badRequest(`no one signs in here as ${address}`);
  return r[0].id;
}

/** The seal that ties a consent return to the install and the person it was sent for, so no other page can turn a job on for them. */
export function consentSeal(ctx: AppContext, installId: string, userId: string): string {
  return createHmac('sha256', ctx.config.SESSION_SECRET).update(`job-consent:${installId}:${userId}`).digest('base64url');
}

/** Where the person goes to consent, or undefined when the job acts as no one or the runtime has no consent page. */
async function consentUrl(ctx: AppContext, p: Principal, i: Install): Promise<string | undefined> {
  const pages = jobRunner(ctx.config)?.pages;
  if (!pages) return undefined;
  const template = await templateOf(ctx, p, i.template);
  if (!template.actsAsPerson) return undefined;
  const back = `${ctx.config.PUBLIC_URL}/jobs/${encodeURIComponent(i.id)}/consented?seal=${consentSeal(ctx, i.id, p.userId)}`;
  return `${pages}/api/consent/${encodeURIComponent(i.template)}?return=${encodeURIComponent(back)}`;
}

/** What a consent return said. */
export type Consented = { readonly on: true; readonly install: Install } | { readonly on: false; readonly how: string; readonly reason: string };

/** The runtime's answer from its consent page: granted turns the job on for the person; anything else leaves it off and says why. */
export async function consented(ctx: AppContext, p: Principal, id: string, seal: string, how: string, reason: string): Promise<Consented> {
  const want = Buffer.from(consentSeal(ctx, id, p.userId));
  const got = Buffer.from(seal);
  if (want.length !== got.length || !timingSafeEqual(want, got)) throw forbidden('this return was not sent for you; turn the job on from its switch again');
  if (how !== 'granted') {
    ctx.log.info('jobs.consent.not', { install: id, how, reason });
    return { on: false, how, reason: reason || (how === 'declined' ? 'you did not pass the sign-in' : 'the runtime did not say why') };
  }
  return { on: true, install: await flip(ctx, p, id, true, p.userId) };
}

/** Stops every job in a workspace at once, or lets them run again: its owner's switch, or an admin's. */
export async function holdWorkspace(ctx: AppContext, p: Principal, slug: string, held: boolean): Promise<{ readonly held: boolean }> {
  const ws = await workspaceBySlug(ctx.db, p.orgId, slug);
  if (!ws) throw notFound(`workspace ${slug}`);
  if (!isWorkspaceOwner(p, ws)) throw forbidden(`only ${slug}'s owner or an org admin stops its jobs`);
  if (held) await ctx.db.query('insert into job_holds (workspace_id, org_id, held_by) values ($1, $2, $3) on conflict (workspace_id) do nothing', [ws.id, p.orgId, p.userId]);
  else await ctx.db.query('delete from job_holds where workspace_id = $1', [ws.id]);
  ctx.log.info('jobs.hold', { workspace: slug, held });
  return { held: (await heldWorkspace(ctx.db, ws.id)) !== undefined };
}

export const JobSettingsSchema = z.object({ models: z.array(z.string().min(1).max(120)).max(50).optional(), cap: z.number().min(0).max(10_000_000).nullable().optional() }).strict();

/** Sets the models a job may pick and the organization's monthly cap on what jobs spend: an admin's. */
export async function putJobSettings(ctx: AppContext, p: Principal, input: z.output<typeof JobSettingsSchema>): Promise<{ readonly models: readonly string[]; readonly cap: number | null }> {
  requireAdmin(p);
  const now = await jobSettings(ctx.db, p.orgId);
  const models = input.models ? [...new Set(input.models.map((m) => m.trim()).filter(Boolean))] : now.models;
  const cap = input.cap === undefined ? now.cap : input.cap;
  await ctx.db.query('insert into job_settings (org_id, models, cap, set_by, set_at) values ($1, $2, $3, $4, now()) on conflict (org_id) do update set models = excluded.models, cap = excluded.cap, set_by = excluded.set_by, set_at = now()', [p.orgId, models, cap, p.userId]);
  ctx.log.info('jobs.settings', { models: models.length, cap });
  return { models, cap };
}
