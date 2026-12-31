/**
 * The estate's settings for Sprout (VAN-5042 points 16, 17, and 19), text at
 * the address `sprout`: which spaces write skills of their own, which skill
 * fills the chief of staff slot, the web, whether a person's own machine may
 * host a conversation (ORC-0077), each person's default model an admin set
 * (ORC-0080), what the model may spend, what one turn may spend (VAN-2034
 * point 7), and how long conversations are kept. Everyone reads it; a System
 * admin writes it, and a Platform admin alone moves how conversations are kept
 * and the organization's limit (VAN-2034). Each change is in the audit log with what it was
 * before. Why the web stays off, where it must, is shown above the settings,
 * and is the hub's to write, never a person's.
 */
import { approveFirst } from '../templates/store.ts';
import { CapacitySchema, type CapacitySettings } from './room/servers.ts';
import { isDeepStrictEqual } from 'node:util';
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { audit } from '../audit.ts';
import { sha256 } from '../crypto.ts';
import { badRequest, conflict, forbidden } from '../http.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';
import type { ChangeResult } from '../text/change.ts';
import { calledName, ESTATE } from './skills/names.ts';
import { liveSkills } from './skills/store.ts';
import { webRoute } from './web.ts';
import { OrgLimitsSchema, orgLimits, setOrgLimits, type OrgLimits } from '../revise/limits.ts';
import { RETENTION_KEY, retentionDays } from './retention.ts';
import { PRIVATE, RecordsSchema, recordsFromText, recordsText, type Records } from './records.ts';
import { AppRuleSchema, DAY, LevelsSchema, LimitWordsSchema, rolloutConfig, rolloutFromText, RolloutSchema, rolloutText, ToldSchema, WaveSchema, type RolloutConfig, type StoredRollout } from './rollout-settings.ts';
import { DEFAULT_PERSONA, PERSONA_NAME, persona as personaRow } from './personas.ts';
import { can, overrides } from '../roles.ts';
import { hubPolicy, saveTurnCaps, turnCapsOf, TurnCapsSchema } from '../hub-settings.ts';

/** The model Sprout runs on until an admin names another: Claude Code's name for its newest Opus, so a new Opus needs no change here. */
export const SPROUT_MODEL = 'opus';

/** The address of the settings. */
export const SPROUT = 'sprout';
const KEY = 'sprout';

/** A skill by the name Sprout calls it: its plugin, a colon, and its own name. */
export const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}:[a-z0-9][a-z0-9-]{0,63}$/;

/** A site in the web lists: a host name, which holds its subdomains too. */
const SITE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

const Cap = z.number().positive().nullable();

/** What one person's morning read of their Desk may cost when an admin names no limit, in US dollars. */
export const DESK_READ_USD = 0.25;

export const SproutSettingsSchema = z
  .object({
    skills: z
      .object({
        workspaces: z.array(z.string().min(1).max(100)).max(500).default([]).describe('The team spaces whose owners write skills of their own, at skills/<space>/<name>'),
        off: z.array(z.string().regex(SKILL_NAME, 'estate:name or space-<space>:name, such as estate:store-brief')).max(500).default([]).describe("The hub's own skills no conversation loads, though they stay in the catalog"),
        chief: z.string().regex(SKILL_NAME, 'estate:name, such as estate:chief-of-staff').optional().describe("The estate's skill that fills the chief of staff slot in a person's conversation for the day; none is the one that ships with Vantage"),
      })
      .strict()
      .default({ workspaces: [], off: [] }),
    web: z
      .object({
        on: z.boolean().default(false).describe("Sprout searches and reads the web with Claude's own web tools; off by default"),
        allow: z.array(z.string().regex(SITE, 'a site by its host, such as example.com')).max(500).default([]).describe('When any, the only sites Sprout searches and reads, each with its subdomains'),
        block: z.array(z.string().regex(SITE, 'a site by its host, such as example.com')).max(500).default([]).describe('Sites Sprout never searches or reads, each with its subdomains'),
      })
      .strict()
      .default({ on: false, allow: [], block: [] }),
    limits: z
      .object({
        daily_usd: Cap.describe("Each person's default limit a day, in US dollars; null is none"),
        monthly_usd: Cap.describe("Each person's default limit a month, in US dollars; null is none, and it sits below the organization's"),
        org_monthly_usd: Cap.describe("The organization's limit a month, in US dollars; null is none"),
      })
      .strict()
      .optional()
      .describe("What the hub's model may spend, for Sprout, revisions, drawings, and small asks together; a person's own limits are set on the Model use page"),
    turns: TurnCapsSchema.optional().describe('What one turn may spend; a turn stops at its cap and says so'),
    seat: z
      .object({
        name: z.string().min(1).max(100).optional().describe('The bought assistant Sprout stands in for'),
        usd_month: z.number().positive().optional().describe("One seat's price a month, in US dollars, shown beside Sprout's cost for each active person"),
        bought: z.number().int().min(0).optional().describe('Seats the organization holds'),
        not_renewed: z.number().int().min(0).optional().describe('Seats it let go instead of renewing'),
      })
      .strict()
      .optional()
      .describe("The bought seat Sprout is measured against (VAN-5032); the hub cannot see a vendor's seats, so an admin writes them here"),
    capacity: CapacitySchema.optional(),
    desk_read: z
      .object({
        on: z.boolean().default(false).describe("Sprout reads each person's Inbox once each morning, for those who turn it on, and writes its pick and reason on each card; off by default"),
        usd_max: z.number().positive().max(5).default(DESK_READ_USD).describe("The most one person's morning read may cost, in US dollars; the cards past it go unread"),
      })
      .strict()
      .default({ on: false, usd_max: DESK_READ_USD })
      .describe("The Inbox's morning read (VAN-5042 point 13); it presses nothing, and each read counts in its person's use"),
    hosts: z
      .object({
        own_machines: z.boolean().default(false).describe("People name their own machine as a host: a conversation they start on it runs there, with their own sign-ins and no gate; off by default"),
        shared: z.boolean().default(false).describe("Graft, the shared host, runs each conversation on an agent template its person may use, in a sandbox of its own, behind the gate. Vantage runs no chat of its own: with shared off and no machines of people's own, Sprout is off; off by default"),
        template: z.string().trim().min(1).max(200).optional().describe("With shared on, the agent template a conversation runs on when its person names none (ORC-0080), equipped as the person's laptop is. Picking it opens it to everyone (ORC-2008)"),
      })
      .strict()
      .default({ own_machines: false, shared: false })
      .describe('Where a conversation may run besides the hub (ORC-0077)'),
    records: RecordsSchema.optional().describe('How conversations are kept: private, or as records with a floor, holds, and compliance readers (VAN-5029)'),
    keep_days: z.number().int().min(1).max(3650).optional().describe('Days a conversation untouched is kept before it is deleted, with its history'),
    model: z.string().trim().min(1).max(100).default(SPROUT_MODEL).describe("The model a conversation runs on when its person, and an admin for them, name none; opus is Claude Code's newest Opus. A conversation on an agent template keeps the template's own"),
    people: z
      .array(
        z
          .object({
            person: z.string().trim().toLowerCase().refine((s) => /^team:[a-z0-9][a-z0-9-]*$/.test(s) || /^[^\s@]+@[^\s@]+$/.test(s), 'a sign-in address, or team:<slug>').describe('The person, by sign-in address, or a team, as team:<slug>; a person\'s own row wins over their team\'s'),
            model: z.string().trim().min(1).max(100).describe('Their default Sprout model'),
            lock: z.boolean().default(false).describe('Hold every conversation of theirs to it: their own default and the composer\'s pick give way, and the pick is hidden'),
          })
          .strict(),
      )
      .max(5000)
      .default([])
      .describe("A person's default Sprout model, set by an admin (ORC-0080 point 6); without lock it stands until they pick their own"),
    waves: z.array(WaveSchema).max(50).default([]).refine((w) => w.filter((x) => x.pilot).length < 2, 'one wave is the pilot').refine((w) => new Set(w.map((x) => x.name.toLowerCase())).size === w.length, 'each wave has a name of its own').describe('Who has Sprout, a wave at a time (VAN-5021 point 19)'),
    everyone_else: z.union([z.enum(['now', 'never']), z.string().regex(DAY)]).default('now').describe('When the people in no wave start: now, never, or a day'),
    rollout: RolloutSchema.default(RolloutSchema.parse({})).describe("A person's first day, and how what is new reaches everyone"),
    apps: z.record(z.string().min(1).max(100), AppRuleSchema).default({}).describe("Who may use each of people's own apps Sprout reaches, and the most it may do there, by its template"),
    models_off: z.array(z.string().trim().min(1).max(100)).max(50).default([]).describe('Models people may not pick'),
    levels: LevelsSchema.default(LevelsSchema.parse({})).describe("The thinking levels people may pick, each true or false; a chat on one that is off runs at the nearest one below it"),
    tell_admins: ToldSchema.default(ToldSchema.parse({})).describe('What the hub tells the admins of, in the Admin lane of the Inbox'),
    at_limit: LimitWordsSchema.default(LimitWordsSchema.parse({})).describe('What happens when a person reaches a limit'),
    persona: z.string().regex(PERSONA_NAME, 'a persona by its name, such as default').default(DEFAULT_PERSONA).describe("The persona a conversation follows when its person picked none and keeps no default of their own (VAN-5046); each persona is at instructions/persona/<name>"),
  })
  .strict();
export type WebSettings = z.output<typeof SproutSettingsSchema>['web'];
export type DeskReadSettings = z.output<typeof SproutSettingsSchema>['desk_read'];
export type SeatSettings = NonNullable<z.output<typeof SproutSettingsSchema>['seat']>;
export type SproutSettings = z.output<typeof SproutSettingsSchema>;

/** The settings as stored: workspaces by id, so a rename keeps them. */
interface Stored extends StoredRollout {
  readonly skills?: { readonly workspaces?: readonly string[]; readonly chief?: string; readonly off?: readonly string[] };
  readonly web?: WebSettings;
  readonly seat?: SeatSettings;
  readonly capacity?: CapacitySettings;
  readonly records?: Records;
  readonly desk_read?: DeskReadSettings;
  readonly hosts?: { readonly own_machines: boolean; readonly shared?: boolean; readonly template?: string | undefined };
  readonly persona?: string;
  readonly model?: string;
  readonly people?: readonly PersonModel[];
}

/** A person's default model, as an admin set it, and whether it is locked. */
export interface PersonModel {
  readonly person: string;
  readonly model: string;
  readonly lock: boolean;
}

export interface SproutConfig extends RolloutConfig {
  /** Workspace ids whose owners write skills. */
  readonly workspaces: ReadonlySet<string>;
  readonly chief?: string;
  /** The hub's own skills no conversation loads, by the names Sprout calls them. */
  readonly skillsOff: ReadonlySet<string>;
  readonly web: WebSettings;
  readonly seat?: SeatSettings;
  /** The servers an admin plans with, and the cores the cloud allows (VAN-5105). */
  readonly capacity?: CapacitySettings;
  readonly deskRead: DeskReadSettings;
  /** The organization's default persona. */
  readonly persona: string;
  /** People may name their own machine as a host. */
  readonly ownMachines: boolean;
  /** The shared host runs a conversation that names an agent template its person holds. */
  readonly sharedHost: boolean;
  /** The template a conversation runs on, on the shared host, when its person names none (ORC-0080). */
  readonly hostTemplate?: string;
  /** The model a conversation runs on when nobody named one for it. */
  readonly model: string;
  /** Each person's default model an admin set, by lowercase sign-in address. */
  readonly people: ReadonlyMap<string, PersonModel>;
}

/** Whether the estate runs chats at all (ORC-0063): on the shared host, with the template a chat runs on, or on its people's own machines. Vantage runs none itself. */
export const chatsOn = (s: Pick<SproutConfig, 'hostTemplate' | 'ownMachines'>): boolean => s.hostTemplate !== undefined || s.ownMachines;

export async function sproutSettings(db: Db, orgId: string): Promise<SproutConfig> {
  const s = ((await orgSetting(db, orgId, KEY)) ?? {}) as Stored;
  return { workspaces: new Set(s.skills?.workspaces ?? []), ...(s.skills?.chief ? { chief: s.skills.chief } : {}), skillsOff: new Set(s.skills?.off ?? []), web: s.web ?? { on: false, allow: [], block: [] }, ...(s.seat ? { seat: s.seat } : {}), ...(s.capacity ? { capacity: s.capacity } : {}), deskRead: s.desk_read ?? { on: false, usd_max: DESK_READ_USD }, persona: s.persona ?? DEFAULT_PERSONA, model: s.model ?? SPROUT_MODEL, ownMachines: s.hosts?.own_machines ?? false, sharedHost: s.hosts?.shared ?? false, ...(s.hosts?.shared && s.hosts.template ? { hostTemplate: s.hosts.template } : {}), people: new Map((s.people ?? []).map((m) => [m.person, m])), ...rolloutConfig(s) };
}

/** Has chats start on a model from now on, for whoever picked none. */
export async function keepModel(ctx: Pick<AppContext, 'db'>, orgId: string, model: string): Promise<void> {
  await setOrgSetting(ctx.db, orgId, KEY, { ...(((await orgSetting(ctx.db, orgId, KEY)) ?? {}) as Stored), model });
}

/** Puts some of the settings back as they were stored, for an admin who undoes a change. */
export async function restoreSettings(ctx: AppContext, p: Principal, before: Record<string, unknown>, after: Record<string, unknown>): Promise<void> {
  const now = ((await orgSetting(ctx.db, p.orgId, KEY)) ?? {}) as Record<string, unknown>;
  const moved = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !isDeepStrictEqual(before[k], after[k]));
  if (moved.includes('records') && !overrides(p)) throw forbidden('only a Platform admin changes how conversations are kept');
  if (moved.some((k) => !isDeepStrictEqual(now[k], after[k]))) throw conflict('That was changed again since, so it cannot be undone from here.');
  const next = Object.fromEntries(Object.entries({ ...now, ...Object.fromEntries(moved.map((k) => [k, before[k]])) }).filter(([, v]) => v !== undefined));
  await setOrgSetting(ctx.db, p.orgId, KEY, next);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.settings.save', surface: p.surface, target: SPROUT, details: { before: now, after: next, undo: true } });
}

/** Team workspaces by slug and by id, for the settings' text. */
async function teamWorkspaces(db: Db, orgId: string): Promise<{ id: string; slug: string }[]> {
  return db.query<{ id: string; slug: string }>("select id, slug from workspaces where org_id = $1 and kind = 'team' and disabled_at is null", [orgId]);
}

const limitsText = (l: OrgLimits) => ({ daily_usd: l.dailyUsd, monthly_usd: l.monthlyUsd, org_monthly_usd: l.orgMonthlyUsd });

/** Saves what the model may spend, what a turn may spend, and how long conversations are kept, where the text names them and they moved; answers whether any did. */
async function writeSpendAndKeep(ctx: AppContext, p: Principal, s: SproutSettings): Promise<boolean> {
  let moved = false;
  if (s.turns) {
    const r = await saveTurnCaps(ctx, p.orgId, s.turns);
    if (r.changed.length) {
      const pick = (x: Readonly<Record<string, unknown>>) => Object.fromEntries(r.changed.map((k) => [k, x[k]]));
      await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.turns.set', surface: p.surface, target: `org:${p.orgId}`, details: { before: pick(r.before), after: pick(r.after) } });
      moved = true;
    }
  }
  if (s.limits) {
    const before = await orgLimits(ctx.db, ctx.config, p.orgId);
    const parsed = OrgLimitsSchema.safeParse({ dailyUsd: s.limits.daily_usd, monthlyUsd: s.limits.monthly_usd, orgMonthlyUsd: s.limits.org_monthly_usd });
    if (!parsed.success) throw badRequest(`${SPROUT}: limits: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
    if (JSON.stringify(before) !== JSON.stringify(parsed.data)) {
      await setOrgLimits(ctx.db, p.orgId, p.userId, parsed.data);
      await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'ai.limits.set', surface: p.surface, target: `org:${p.orgId}`, details: { before, after: parsed.data } });
      moved = true;
    }
  }
  if (s.keep_days !== undefined) {
    const before = await retentionDays(ctx, p.orgId);
    if (before !== s.keep_days) {
      await setOrgSetting(ctx.db, p.orgId, RETENTION_KEY, s.keep_days);
      await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.retention.set', surface: p.surface, target: `org:${p.orgId}`, details: { before, after: s.keep_days } });
      moved = true;
    }
  }
  return moved;
}

export async function sproutSettingsThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const [s, teams, limits, keep, stored, policy] = await Promise.all([sproutSettings(ctx.db, p.orgId), teamWorkspaces(ctx.db, p.orgId), orgLimits(ctx.db, ctx.config, p.orgId), retentionDays(ctx, p.orgId), orgSetting(ctx.db, p.orgId, KEY) as Promise<Stored | undefined>, hubPolicy(ctx, p.orgId)]);
  // Who is in a wave, and who an app is for, are for those who read the room.
  const room = can(p, 'sprout', 'read');
  const slugs = teams.filter((w) => s.workspaces.has(w.id)).map((w) => w.slug);
  const body = { skills: { workspaces: slugs, ...(s.chief ? { chief: s.chief } : {}), ...(s.skillsOff.size ? { off: [...s.skillsOff] } : {}) }, web: s.web, desk_read: s.deskRead, hosts: { own_machines: s.ownMachines, shared: s.sharedHost, ...(stored?.hosts?.template ? { template: stored.hosts.template } : {}) }, limits: limitsText(limits), turns: turnCapsOf(policy), ...(s.seat ? { seat: s.seat } : {}), ...(s.capacity ? { capacity: s.capacity } : {}), records: await recordsText(ctx.db, p.orgId, stored?.records ?? PRIVATE), keep_days: keep, persona: s.persona, model: s.model, ...(room && s.people.size ? { people: [...s.people.values()] } : {}), ...(room ? await rolloutText(ctx.db, p.orgId, s) : {}) };
  const noWeb = room ? webRoute(ctx.config) : undefined;
  const text = `${noWeb ? `# The web stays off: ${noWeb}.\n` : ''}${stringify(body, { lineWidth: 0 })}`;
  return { address: SPROUT, version: (await sha256(text)).slice(0, 16), text };
}

export async function writeSproutSettings(ctx: AppContext, p: Principal, text: string): Promise<ChangeResult> {
  if (!can(p, 'sprout', 'act')) throw forbidden("only a System admin changes Sprout's settings (VAN-2034)");
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (err) {
    throw badRequest(`${SPROUT} does not read as YAML: ${(err as Error).message}`);
  }
  const parsed = SproutSettingsSchema.safeParse(raw);
  if (!parsed.success) throw badRequest(`${SPROUT}: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'the settings'}: ${i.message}`).join('; ')}`);
  const teams = await teamWorkspaces(ctx.db, p.orgId);
  const ids = parsed.data.skills.workspaces.map((slug) => {
    const w = teams.find((t) => t.slug === slug);
    if (!w) throw badRequest(`${slug} is not a team space; space skills are for team spaces`);
    // Its skills would share an address with the estate's own.
    if (slug === ESTATE) throw badRequest(`${slug} cannot write skills: ${ESTATE} is the name of the estate's own skills`);
    return w.id;
  });
  const chief = parsed.data.skills.chief;
  if (chief && !(await liveSkills(ctx.db, p.orgId)).some((r) => r.origin === 'estate' && calledName(r) === chief)) throw badRequest(`skills.chief: ${chief} is not one of the estate's own skills; write it at skills/${ESTATE}/<name> first`);
  const noWeb = parsed.data.web.on ? webRoute(ctx.config) : undefined;
  if (noWeb) throw badRequest(`web.on: the web stays off on this hub: ${noWeb}`);
  if (!(await personaRow(ctx.db, p.orgId, parsed.data.persona))) throw badRequest(`persona: ${parsed.data.persona} is not a persona; write instructions/persona/${parsed.data.persona} first`);
  const before = ((await orgSetting(ctx.db, p.orgId, KEY)) ?? {}) as Stored;
  const records = parsed.data.records ? await recordsFromText(ctx.db, p.orgId, parsed.data.records) : before.records;
  const next: Stored = { web: parsed.data.web, desk_read: parsed.data.desk_read, ...(parsed.data.seat ? { seat: parsed.data.seat } : {}), ...(parsed.data.capacity ? { capacity: parsed.data.capacity } : {}), ...(records ? { records } : {}), skills: { workspaces: [...new Set(ids)], ...(parsed.data.skills.chief ? { chief: parsed.data.skills.chief } : {}), ...(parsed.data.skills.off.length ? { off: [...new Set(parsed.data.skills.off)] } : {}) }, ...(parsed.data.hosts.own_machines || parsed.data.hosts.shared || before.hosts ? { hosts: parsed.data.hosts } : {}), ...(parsed.data.persona !== DEFAULT_PERSONA || before.persona ? { persona: parsed.data.persona } : {}), ...(parsed.data.model !== SPROUT_MODEL || before.model ? { model: parsed.data.model } : {}), ...(parsed.data.people.length || before.people ? { people: uniquePeople(parsed.data.people) } : {}), ...(await rolloutFromText(ctx.db, p.orgId, parsed.data)) };
  await platformOnly(ctx, p, parsed.data, before.records, records);
  // The database keeps an object's keys in its own order, so the two are compared as values.
  const same = isDeepStrictEqual(before, next);
  const moved = await writeSpendAndKeep(ctx, p, parsed.data);
  if (same && !moved) return { address: SPROUT, status: 'unchanged', version: '', message: `${SPROUT} already says that` };
  if (!same) {
    await setOrgSetting(ctx.db, p.orgId, KEY, next);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.settings.save', surface: p.surface, target: SPROUT, details: { before, after: next } });
    // Picking the agent chats run on puts it to use, so one never approved is approved by the same act (ORC-2008).
    if (parsed.data.hosts.template) await approveFirst(ctx, p, parsed.data.hosts.template);
  }
  const { version } = await sproutSettingsThing(ctx, p);
  return { address: SPROUT, status: 'saved', version, message: `saved ${SPROUT}; a conversation that starts from now on follows it` };
}

/** Refuses a move of what stays a Platform admin's (VAN-2034): how conversations are kept, and the organization's limit. */
async function platformOnly(ctx: AppContext, p: Principal, s: SproutSettings, was: Records | undefined, next: Records | undefined): Promise<void> {
  if (overrides(p)) return;
  const [limits, keep] = await Promise.all([orgLimits(ctx.db, ctx.config, p.orgId), retentionDays(ctx, p.orgId)]);
  const moved = [
    ...(isDeepStrictEqual(was ?? PRIVATE, next ?? PRIVATE) ? [] : ['records']),
    ...(s.keep_days === undefined || s.keep_days === keep ? [] : ['keep_days']),
    ...(!s.limits || s.limits.org_monthly_usd === limits.orgMonthlyUsd ? [] : ['limits.org_monthly_usd']),
  ];
  if (moved.length) throw forbidden(`only a Platform admin changes ${moved.join(' and ')}`);
}

/** The people's models, each person once. */
function uniquePeople(people: readonly PersonModel[]): PersonModel[] {
  const seen = new Set<string>();
  return people.map((m) => {
    if (seen.has(m.person)) throw badRequest(`people: ${m.person} is listed twice`);
    seen.add(m.person);
    return m;
  });
}
