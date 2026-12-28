/**
 * Installs by kind of space (VAN-3112). An admin installs a template into
 * every workspace of a kind with a rule: it installs into each such
 * workspace now, and into each one made or changed to fit later, each
 * with the rule's settings and on its trigger. Each starts off, unless
 * the rule says `on`: then the rule's maker turns each space job on as it
 * is made, as they could by hand (VANW-6777).
 * Taking the rule away removes the installs it made; an install an admin
 * made by hand stays. A change to the rule reaches each install it made
 * that still holds the rule's old value; one its space changed keeps its
 * own and reads as differing from its rule (VAN-3210), so the estate sets
 * a setting once and a space's own choice is seen, never drifted into.
 */
import { z } from 'zod';
import { memberTeams } from '../auth/identity.ts';
import type { AppContext } from '../context.ts';
import type { Principal, SystemRole } from '../auth/principal.ts';
import type { WorkspaceRow } from '../authz.ts';
import { maybe } from '../db/db.ts';
import { ulid } from '../decisions/ulid.ts';
import { badRequest, conflict, forbidden, notFound } from '../http.ts';
import { changeInstall, installInto, outsideFits, removeInstall, SettingsSchema, switchInstall, templateOf, triggerOf, type SettingsInput } from './install-write.ts';
import { liveInstalls } from './install.ts';
import { FOLLOWED, reads, ruleValue, same, type Followed } from './rule-follow.ts';
import { isFit, workspaceFits, type Fit } from './fit.ts';
import { jobTemplate, type JobTemplate } from './templates.ts';
import { approveFirst } from '../templates/store.ts';
import { treeOf } from '../steering/rules.ts';
import { can } from '../roles.ts';

export const RuleSchema = SettingsSchema.extend({ template: z.string().min(1), fit: z.string().min(1).max(120), on: z.boolean().optional() }).strict();
export type RuleInput = z.output<typeof RuleSchema>;

export const RuleChangeSchema = SettingsSchema.pick({ acts: true, budget: true, guidance: true, outside: true }).strict();
export type RuleChange = z.output<typeof RuleChangeSchema>;

/** One rule: a template installed into every workspace of a kind. */
export interface Rule {
  readonly id: string;
  readonly template: string;
  readonly fit: Fit;
  readonly settings: SettingsInput;
  /** Each install it makes is turned on as its maker, so the job runs in a new space with nobody switching it (VANW-6777). */
  readonly on: boolean;
  readonly madeBy: string;
  readonly madeAt: string;
}

interface RuleRow {
  readonly id: string;
  readonly template: string;
  readonly fit: string;
  readonly settings: SettingsInput;
  readonly turns_on: boolean;
  readonly made_by: string;
  readonly made_at: Date;
}

const fromRow = (r: RuleRow): Rule => ({ id: r.id, template: r.template, fit: r.fit as Fit, settings: r.settings, on: r.turns_on, madeBy: r.made_by, madeAt: new Date(r.made_at).toISOString() });

/** The rules in force in an organization. */
export async function liveRules(db: AppContext['db'], orgId: string): Promise<Rule[]> {
  return (await db.query<RuleRow>('select * from job_rules where org_id = $1 and removed_at is null order by made_at', [orgId])).map(fromRow);
}

/** The Platform admin who made a rule, as the one its later installs act as: the history names who decided. */
async function maker(db: AppContext['db'], orgId: string, userId: string): Promise<Principal | undefined> {
  const u = await maybe<{ subject: string; system_role: SystemRole | null }>(db, 'select subject, system_role from users where id = $1 and org_id = $2 and disabled_at is null', [userId, orgId]);
  if (u?.system_role !== 'platform') return undefined;
  const teamIds = await memberTeams(db, userId, orgId);
  return { userId, orgId, subject: u.subject, system: 'platform', teamIds, surface: 'system', via: 'none' };
}

/** What one rule did in one workspace: installed, already there, or why it could not. */
export interface Applied {
  readonly workspace: string;
  readonly install?: string;
  readonly skipped?: string;
}

/** Installs a rule's template into one workspace that fits, unless one is there already. */
async function applyTo(ctx: AppContext, p: Principal, rule: Rule, template: JobTemplate, ws: WorkspaceRow): Promise<Applied> {
  const there = await maybe<{ id: string }>(ctx.db, 'select id from job_installs where workspace_id = $1 and template = $2 and removed_at is null', [ws.id, rule.template]);
  if (there) return { workspace: ws.slug, skipped: `already installed as ${there.id}` };
  try {
    const made = await installInto(ctx, p, ws, template, rule.settings, { rule: rule.id });
    if (rule.on && made.mode === 'workspace') await switchInstall(ctx, p, made.id, true);
    return { workspace: ws.slug, install: made.id };
  } catch (err) {
    ctx.log.warn('jobs.rule.skipped', { rule: rule.id, workspace: ws.slug, why: (err as Error).message });
    return { workspace: ws.slug, skipped: (err as Error).message };
  }
}

/** Makes a rule and installs its template into every live workspace of its kind (admin). */
export async function makeRule(ctx: AppContext, p: Principal, input: RuleInput): Promise<{ rule: Rule; applied: Applied[] }> {
  if (!can(p, 'jobs', 'act')) throw forbidden('only whoever acts in the Jobs room installs a job into every space of a kind (VAN-3112)');
  if (!isFit(input.fit)) throw badRequest('fit is personal, team, program, program:<key>, scope:<key>, or workspace:<slug>');
  const fit = input.fit.toLowerCase() as Fit;
  const template = await templateOf(ctx, p, input.template);
  if (template.mode === 'live') throw badRequest(`${template.name} is a live template: it is installed into one space, on request, or switched on for the whole organization (ORC-0067)`);
  if (template.fits.length && !template.fits.includes(fit)) throw badRequest(`${template.name} fits ${template.fits.join(', ')}, not ${fit}`);
  // A trigger the template cannot take is refused here, once, and never skipped workspace by workspace.
  outsideFits(input.outside, triggerOf(input.trigger, template), template.name);
  const { template: _t, fit: _f, on, ...settings } = input;
  const id = `rule_${ulid().toLowerCase()}`;
  try {
    await ctx.db.query('insert into job_rules (id, org_id, template, fit, settings, turns_on, made_by) values ($1, $2, $3, $4, $5, $6, $7)', [id, p.orgId, template.name, fit, JSON.stringify(settings), on === true, p.userId]);
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw conflict(`${template.name} is already installed into every ${fit} space`);
    throw err;
  }
  const rule = (await liveRules(ctx.db, p.orgId)).find((r) => r.id === id)!;
  const spaces = await ctx.db.query<WorkspaceRow>('select * from workspaces where org_id = $1 and disabled_at is null order by slug', [p.orgId]);
  const applied: Applied[] = [];
  const tree = await treeOf(ctx.db, p.orgId);
  for (const ws of spaces.filter((w) => workspaceFits(fit, w, tree))) applied.push(await applyTo(ctx, p, rule, template, ws));
  await approveFirst(ctx, p, template.name);
  ctx.log.info('jobs.rule.made', { rule: id, template: template.name, fit, installed: applied.filter((a) => a.install).length });
  return { rule, applied };
}

/** What a change to a rule did: the installs it moved, and those that kept their space's own value, by space and setting. */
export interface RuleChanged {
  readonly rule: Rule;
  readonly moved: readonly string[];
  readonly kept: readonly { readonly workspace: string; readonly settings: readonly Followed[] }[];
}

/** Changes a rule (admin): each install it made that still holds the rule's old value of a setting takes the new one, and one its space changed keeps its own. */
export async function changeRule(ctx: AppContext, p: Principal, id: string, input: RuleChange): Promise<RuleChanged> {
  if (!can(p, 'jobs', 'act')) throw forbidden('only whoever acts in the Jobs room changes a job installed into every space of a kind (VAN-3112)');
  const rule = (await liveRules(ctx.db, p.orgId)).find((r) => r.id === id);
  if (!rule) throw notFound(`rule ${id}`);
  if (input.outside !== undefined) outsideFits(input.outside, triggerOf(rule.settings.trigger, await templateOf(ctx, p, rule.template)), rule.template);
  const fields = FOLLOWED.filter((f) => input[f] !== undefined && !same(input[f], ruleValue(rule.settings, f)));
  const settings: SettingsInput = { ...rule.settings, ...Object.fromEntries(fields.map((f) => [f, input[f]])) };
  await ctx.db.query('update job_rules set settings = $3 where org_id = $1 and id = $2', [p.orgId, id, JSON.stringify(settings)]);
  const made = (await liveInstalls(ctx.db, p.orgId)).filter((i) => i.rule === id);
  const slugs = new Map((await ctx.db.query<{ id: string; slug: string }>('select id, slug from workspaces where id = any($1::text[])', [made.map((i) => i.workspaceId)])).map((w) => [w.id, w.slug]));
  const moved: string[] = [];
  const kept: { workspace: string; settings: Followed[] }[] = [];
  for (const i of made) {
    const follows = fields.filter((f) => reads(i, f) && same(i[f], ruleValue(rule.settings, f)));
    const own = fields.filter((f) => reads(i, f) && !follows.includes(f));
    if (follows.length) {
      await changeInstall(ctx, p, i.id, Object.fromEntries(follows.map((f) => [f, settings[f]])));
      moved.push(i.id);
    }
    if (own.length) kept.push({ workspace: slugs.get(i.workspaceId) ?? i.workspaceId, settings: own });
  }
  ctx.log.info('jobs.rule.changed', { rule: id, fields, moved: moved.length, kept: kept.length });
  return { rule: (await liveRules(ctx.db, p.orgId)).find((r) => r.id === id)!, moved, kept };
}

/** Takes a rule away (admin), and with it the installs it made. */
export async function removeRule(ctx: AppContext, p: Principal, id: string): Promise<{ removed: number }> {
  if (!can(p, 'jobs', 'act')) throw forbidden('only whoever acts in the Jobs room removes a job from every space of a kind');
  const r = await ctx.db.query<{ id: string }>('update job_rules set removed_at = now(), removed_by = $3 where org_id = $1 and id = $2 and removed_at is null returning id', [p.orgId, id, p.userId]);
  if (!r.length) throw notFound(`rule ${id}`);
  const made = await ctx.db.query<{ id: string }>('select id from job_installs where org_id = $1 and rule = $2 and removed_at is null', [p.orgId, id]);
  for (const i of made) await removeInstall(ctx, p, i.id);
  ctx.log.info('jobs.rule.removed', { rule: id, installs: made.length });
  return { removed: made.length };
}

/**
 * Installs every rule's template that fits a workspace made or changed
 * just now. It acts as the rule's maker, so the history names who decided.
 * A rule whose template the runtime runs no more is skipped, and logged.
 */
export async function applyRules(ctx: AppContext, orgId: string, workspaceId: string): Promise<Applied[]> {
  const ws = await maybe<WorkspaceRow>(ctx.db, 'select * from workspaces where id = $1 and disabled_at is null', [workspaceId]);
  if (!ws) return [];
  const out: Applied[] = [];
  const tree = await treeOf(ctx.db, orgId);
  for (const rule of (await liveRules(ctx.db, orgId)).filter((r) => workspaceFits(r.fit, ws, tree))) {
    const p = await maker(ctx.db, orgId, rule.madeBy);
    if (!p) {
      ctx.log.warn('jobs.rule.maker', { rule: rule.id, maker: rule.madeBy });
      out.push({ workspace: ws.slug, skipped: 'the admin who made the rule is no longer an admin here' });
      continue;
    }
    const template = await jobTemplate(ctx, p, rule.template);
    if (!template) {
      ctx.log.warn('jobs.rule.template', { rule: rule.id, template: rule.template });
      out.push({ workspace: ws.slug, skipped: `the runtime runs no job named ${rule.template} now` });
      continue;
    }
    out.push(await applyTo(ctx, p, rule, template, ws));
  }
  return out;
}

