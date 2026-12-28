/**
 * The organization's switch for a personal live template (ORC-0067). A
 * personal template names tools over one person's own things: their mail,
 * their calendar, their files. A Platform admin turns one on once, for
 * everyone, at the version the catalog offers then. The switch is every
 * person's consent, as an install is a workspace's (VAN-3106), so nobody
 * asks for it one by one. A newer version serves nobody until an admin
 * switches that version on, so the hub's net reads what the catalog offers
 * each minute and tells the admins once for each such version. The
 * runtime reads a switch back before a session holds the template; the
 * hub never calls a tool itself.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { channelName, maybe } from '../db/db.ts';
import { audit } from '../audit.ts';
import { dropCopies } from '../day/copy.ts';
import { WORK_CHANNEL } from '../db/tell.ts';
import { dropFiles } from '../files/listed.ts';
import { endShared } from '../files/session.ts';
import { badRequest, conflict, forbidden, notFound } from '../http.ts';
import { templateOf } from '../jobs/install-write.ts';
import { jobTemplates } from '../jobs/templates.ts';
import { addressesOf, isRunner } from '../jobs/view.ts';
import { can } from '../roles.ts';
import { notifyPerson } from '../notify/notify.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { sproutHref } from '../web/sprout-paths.ts';

/** Where text and links name a switch. */
export const SWITCHES = 'switches';

export interface Switch {
  readonly template: string;
  readonly version: number;
  readonly on: boolean;
  /** Who set it last, by user id, and when. */
  readonly by: string;
  readonly at: string;
}

interface Row {
  readonly template: string;
  readonly version: number;
  readonly is_on: boolean;
  readonly set_by: string;
  readonly set_at: Date;
}

const fromRow = (r: Row): Switch => ({ template: r.template, version: r.version, on: r.is_on, by: r.set_by, at: new Date(r.set_at).toISOString() });

/** Every switch an organization has set, on or off. */
export async function switches(db: Db, orgId: string): Promise<Switch[]> {
  return (await db.query<Row>('select template, version, is_on, set_by, set_at from tool_switches where org_id = $1 order by template', [orgId])).map(fromRow);
}

/** Whether a personal template is on for an organization's people. */
export const switchedOn = async (db: Db, orgId: string, template: string): Promise<boolean> => (await maybe(db, 'select 1 as on from tool_switches where org_id = $1 and template = $2 and is_on', [orgId, template])) !== undefined;

export const SwitchSchema = z
  .object({
    on: z.boolean(),
    /** The version the admin read and turns on; the catalog must still offer it. */
    version: z.number().int().min(1).optional(),
  })
  .strict();
export type SwitchInput = z.output<typeof SwitchSchema>;

/**
 * Turns a personal template on for the whole organization, at one
 * version, or off again. On names the version the admin read: when the
 * catalog offers another by then, nothing is switched, so no one consents
 * to tools they did not see.
 */
export async function setSwitch(ctx: AppContext, p: Principal, template: string, input: SwitchInput): Promise<Switch> {
  if (!can(p, 'jobs', 'act')) throw forbidden("only whoever acts in the Jobs room turns a person's tools on or off for the organization (ORC-0067)");
  let version: number;
  if (input.on) {
    const t = await templateOf(ctx, p, template);
    if (t.mode !== 'live' || t.covers !== 'personal') throw badRequest(`${t.name} is not a personal live template; ${t.mode === 'live' ? 'a space one is installed into a space' : 'a job is installed into a space'}`);
    if (t.version === null) throw conflict(`the catalog names no version of ${t.name}, so there is nothing to switch on`);
    if (input.version === undefined) throw badRequest(`name the version of ${t.name} you turn on (version); the catalog offers ${t.version}`);
    if (input.version !== t.version) throw conflict(`the catalog offers version ${t.version} of ${t.name} now, not ${input.version}; read it, then switch that one on`);
    version = t.version;
  } else {
    const was = await maybe<Row>(ctx.db, 'select template, version, is_on, set_by, set_at from tool_switches where org_id = $1 and template = $2', [p.orgId, template]);
    if (!was) throw notFound(`switch ${template}: it was never turned on`);
    version = was.version;
  }
  const row = await ctx.db.transaction(async (tx) => {
    // Turned on, the version the admin read is the one the catalog offers.
    const r = (
      await tx.query<Row>(
        `insert into tool_switches (org_id, template, version, is_on, set_by, offered, offered_at) values ($1, $2, $3, $4, $5, case when $4 then $3::int end, case when $4 then now() end)
           on conflict (org_id, template) do update set version = excluded.version, is_on = excluded.is_on, set_by = excluded.set_by, set_at = now(),
             offered = coalesce(excluded.offered, tool_switches.offered), offered_at = coalesce(excluded.offered_at, tool_switches.offered_at)
           returning template, version, is_on, set_by, set_at`,
        [p.orgId, template, version, input.on, p.userId],
      )
    )[0]!;
    await tx.query('insert into tool_switch_events (org_id, template, version, is_on, actor_id) values ($1, $2, $3, $4, $5)', [p.orgId, template, version, input.on, p.userId]);
    // Each day is read again when next asked for (VAN-3192): off, what people's tools read is no longer the hub's to keep; on, a day read while the switch was off or behind says so no more.
    await dropCopies(tx, p.orgId);
    // Off, the names of people's files are no longer the hub's to keep either (VAN-5028 point 12).
    if (!input.on && template === ctx.config.SPROUT_FILES_TEMPLATE) await dropFiles(tx, p.orgId);
    return r;
  });
  if (template === ctx.config.SPROUT_FILES_TEMPLATE) {
    await endShared(ctx, p.orgId);
    ctx.db.tell(WORK_CHANNEL, 'drive');
  }
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: input.on ? 'tools.switch.on' : 'tools.switch.off', surface: p.surface, target: `${SWITCHES}/${template}`, details: { version } });
  return fromRow(row);
}

/** One personal template beside its switch: what an admin reads before turning it on. */
export interface PersonalTool {
  readonly template: string;
  readonly title: string;
  /** The version the catalog offers now; null when it names none, or lists the template no more. */
  readonly offers: number | null;
  readonly on: boolean;
  /** The version last switched; null when it never was. */
  readonly version: number | null;
  /** Who set the switch last, by address, and when. */
  readonly by: string | null;
  readonly at: string | null;
}

/** Whether a switch gives anyone tools now: it is on, at the version the catalog offers. */
export const serves = (t: PersonalTool): boolean => t.on && t.version !== null && t.version === t.offers;

/**
 * Every personal template the catalog offers, each with its switch, and
 * each switch whose template the catalog lists no more (admin). With no
 * catalog there is nothing to turn on, and the switches still read.
 */
export async function personalTools(ctx: AppContext, p: Principal): Promise<{ readonly tools: PersonalTool[]; readonly catalog: boolean; readonly error?: string }> {
  if (!can(p, 'jobs', 'read')) throw forbidden("only whoever reads the Jobs room reads the organization's switches (ORC-0067)");
  const [read, set] = await Promise.all([jobTemplates(ctx, p), switches(ctx.db, p.orgId)]);
  const who = await addressesOf(ctx, set.map((s) => s.by));
  const offered = new Map((read?.templates ?? []).filter((t) => t.mode === 'live' && t.covers === 'personal').map((t) => [t.name, t]));
  const switched = new Map(set.map((s) => [s.template, s]));
  const tools = [...new Set([...offered.keys(), ...switched.keys()])].sort().map((name): PersonalTool => {
    const t = offered.get(name);
    const s = switched.get(name);
    return { template: name, title: t?.title ?? name, offers: t?.version ?? null, on: s?.on ?? false, version: s?.version ?? null, by: s ? (who.get(s.by) ?? s.by) : null, at: s?.at ?? null };
  });
  return { tools, catalog: read !== undefined, ...(read?.error ? { error: read.error } : {}) };
}

/** One switch as the runtime reads it back, for a person. */
export interface SwitchBack {
  readonly template: string;
  readonly version: number;
  readonly on: boolean;
  /** Who set it, by address. */
  readonly by: string;
  /** Whether the person is one of the organization's: the switch covers them. */
  readonly covers: boolean;
}

/**
 * A switch as the runtime reads it back before a session holds its
 * template. Only the runtime's own agent or a Platform admin reads one. A
 * template never switched is not found.
 */
export async function switchBack(ctx: AppContext, p: Principal, template: string, address: string | undefined): Promise<SwitchBack> {
  if (!can(p, 'jobs', 'read') && !(await isRunner(ctx, p))) throw forbidden("only the runtime's own agent or whoever reads the Jobs room reads a switch back");
  const r = await maybe<Row>(ctx.db, 'select template, version, is_on, set_by, set_at from tool_switches where org_id = $1 and template = $2', [p.orgId, template]);
  if (!r) throw notFound(`switch ${template}`);
  const want = address?.trim().toLowerCase();
  const person = want ? await maybe(ctx.db, 'select 1 as ok from users where org_id = $1 and lower(email) = $2 and disabled_at is null and pending_since is null', [p.orgId, want]) : undefined;
  const who = await addressesOf(ctx, [r.set_by]);
  return { template: r.template, version: r.version, on: r.is_on, by: who.get(r.set_by) ?? r.set_by, covers: person !== undefined };
}

/** A switch's history, oldest first. */
export async function switchEvents(ctx: AppContext, orgId: string, template: string): Promise<{ at: string; by: string; on: boolean; version: number }[]> {
  const rows = await ctx.db.query<{ at: Date; actor_id: string; is_on: boolean; version: number }>('select at, actor_id, is_on, version from tool_switch_events where org_id = $1 and template = $2 order by position', [orgId, template]);
  const who = await addressesOf(ctx, rows.map((r) => r.actor_id));
  return rows.map((r) => ({ at: new Date(r.at).toISOString(), by: who.get(r.actor_id) ?? r.actor_id, on: r.is_on, version: r.version }));
}

/** A switch on at an older version than the catalog offers, as the net last read it: it serves nobody until an admin turns the newer one on. */
export interface Behind {
  readonly template: string;
  readonly version: number;
  readonly offered: number;
}

/** Every switch of the organization that is on and behind the catalog. Reads only the hub's own table. */
export async function behindSwitches(db: Db, orgId: string): Promise<Behind[]> {
  return db.query<Behind>('select template, version, offered from tool_switches where org_id = $1 and is_on and offered is not null and offered <> version order by template', [orgId]);
}

/** The organizations with a switch on: the net reads the catalog for each. */
export async function switchedOrgs(db: Db): Promise<string[]> {
  return (await db.query<{ org_id: string }>('select distinct org_id from tool_switches where is_on')).map((r) => r.org_id);
}

/** What one pass of the net found: the switches it read, those behind, and the admins it told. */
export interface NetPass {
  readonly read: number;
  readonly behind: number;
  readonly told: number;
}

/**
 * The net under the switches: reads the version the catalog offers of each
 * switch that is on, keeps it on the switch, and tells every admin, once
 * for each version, when a switch is behind it. A catalog that does not
 * answer changes nothing, and the next pass reads again.
 */
export async function switchNet(ctx: AppContext, orgId: string): Promise<NetPass> {
  const log = ctx.log.child({ task: 'tools.net', orgId });
  const on = (await switches(ctx.db, orgId)).filter((s) => s.on);
  if (!on.length) return { read: 0, behind: 0, told: 0 };
  const read = await jobTemplates(ctx, { orgId });
  if (!read || read.error) {
    log.warn('tools.net.catalog', { error: read?.error ?? 'the hub reads no catalog' });
    return { read: 0, behind: 0, told: 0 };
  }
  const offered = new Map(read.templates.filter((t) => t.mode === 'live' && t.covers === 'personal').map((t) => [t.name, t]));
  const behind: { readonly template: string; readonly title: string; readonly version: number; readonly offers: number }[] = [];
  for (const s of on) {
    const t = offered.get(s.template);
    const offers = t?.version ?? null;
    await ctx.db.query('update tool_switches set offered = $3, offered_at = now() where org_id = $1 and template = $2 and offered is distinct from $3', [orgId, s.template, offers]);
    if (t && offers !== null && offers !== s.version) behind.push({ template: s.template, title: t.title, version: s.version, offers });
  }
  let told = 0;
  if (behind.length) {
    const admins = await ctx.db.query<{ id: string }>("select id from users where org_id = $1 and disabled_at is null and pending_since is null and system_role in ('admin', 'platform') order by id", [orgId]);
    const link = `${ctx.config.PUBLIC_URL}${sproutHref('tools')}`;
    for (const b of behind) {
      const title = `Version ${b.offers} of ${b.title} serves nobody until you turn it on`;
      const body = `The catalog now offers version ${b.offers} of ${b.title}; version ${b.version} is the one switched on. Until an admin reads the new version and turns it on, nobody has its tools: Sprout cannot use them, and Today shows nothing they read.`;
      for (const a of admins) {
        const n = await notifyPerson(ctx, { orgId, workspaceId: null, userId: a.id, kind: 'tools', title, body, link, once: `tools:${b.template}:${b.offers}` });
        if (!n.row) continue;
        told++;
        await ctx.db.notify(channelName(PERSON_CHANNEL_PREFIX, a.id), '{"delivered":true}');
      }
    }
  }
  log.info('tools.net', { read: on.length, behind: behind.map((b) => `${b.template}: ${b.version} of ${b.offers}`), told });
  return { read: on.length, behind: behind.length, told };
}
