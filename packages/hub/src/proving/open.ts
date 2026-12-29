/**
 * Opening a proving space, and who holds one. A space is a whole
 * organization on made-up work: two people, a program with its roadmap and
 * work, and every space job its home runs, each switched on. A builder
 * makes the event there, runs the job by hand, and reads what came of it,
 * where waiting for the same thing on real work could take a week. It goes
 * when its check closes it, or once nobody has used it for a while.
 */
import { stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { overrides } from '../roles.ts';
import { ensureUser } from '../auth/identity.ts';
import { maybe, type Db } from '../db/db.ts';
import { badRequest, conflict, forbidden, notFound } from '../http.ts';
import { createTeamWorkspace } from '../workspace-create.ts';
import { workspaceBySlug } from '../authz.ts';
import { installsOfTemplates, liveInstalls, type Install } from '../jobs/install.ts';
import { installInto, switchInstall, templateOf, TriggerSchema } from '../jobs/install-write.ts';
import { listsFor } from '../tracking/projects.ts';
import { asPerson } from './call.ts';
import { homeOf, isProving, provingId, servedBy } from './org.ts';
import { wipe } from './wipe.ts';

/** The most proving spaces one organization, and one person, keep open. */
export const OPEN_MAX = 8;
export const OWN_MAX = 3;
/** How long a space nobody uses is kept. */
export const UNUSED_HOURS = 6;

/** What a space says of itself, kept in its settings. */
export interface Proving {
  readonly by: string;
  /** The item its check proves, when the builder named one. */
  readonly item: string | null;
  readonly usedAt: string;
}

export interface Space extends Proving {
  readonly id: string;
}

export interface Opened {
  readonly id: string;
  /** The jobs switched on, by template. */
  readonly jobs: readonly string[];
  /** The jobs its home runs that this space could not, each with why. */
  readonly without: readonly string[];
}

const SCOPES = stringify({
  source: 'hub',
  scopes: [
    { id: 'commerce', name: 'Commerce', kind: 'department', steward: 'ada@example.com' },
    { id: 'shop', name: 'Shop', kind: 'program', parent: 'commerce', steward: 'ada@example.com' },
  ],
  workspaces: { shop: { owner: 'shop', level: 'internal' } },
});
const KINDS = [
  { address: 'shop/shop-roadmap', text: 'title: Shop roadmap\nkind:\n  name: Shop roadmap\n  base: roadmap-item\n  parts: [shop/shop-work]\nviews: []\n' },
  { address: 'shop/shop-work', text: 'title: Shop work\nkind:\n  name: Shop work\n  base: work-item\nviews: []\n' },
];

const spaceOf = (r: { id: string; proving: Proving }): Space => ({ id: r.id, ...r.proving });

/** The proving spaces opened from an organization, the newest use first. */
export async function spacesOf(db: Db, home: string): Promise<Space[]> {
  const rows = await db.query<{ id: string; proving: Proving }>(`select id, settings -> 'proving' as proving from orgs where id <> $1 and ${servedBy('id', '$1')} order by settings #>> '{proving,usedAt}' desc`, [home]);
  return rows.map(spaceOf);
}

/** One space its opener or a Platform admin may act in, marked as used. */
export async function heldSpace(ctx: AppContext, p: Principal, id: string): Promise<Space> {
  const row = isProving(id) && homeOf(id) === p.orgId ? await maybe<{ id: string; proving: Proving }>(ctx.db, "select id, settings -> 'proving' as proving from orgs where id = $1", [id]) : undefined;
  if (!row) throw notFound(`proving space ${id}; it is wiped once closed, or after ${UNUSED_HOURS} hours unused, so open another`);
  if (row.proving.by !== p.userId && !overrides(p)) throw forbidden('a proving space is its opener\'s; open one of your own');
  await ctx.db.query("update orgs set settings = jsonb_set(settings, '{proving,usedAt}', to_jsonb($2::text)) where id = $1", [id, new Date().toISOString()]);
  return spaceOf(row);
}

/** Who may open one: a person, or an agent of theirs; never an app, a guest's look, or work already inside one. */
function mayOpen(p: Principal): void {
  if (p.connector || p.module || p.mirror || p.viewAs) throw forbidden('a person, or an agent acting for one, opens a proving space');
  if (isProving(p.orgId)) throw conflict('this is a proving space already');
}

/** Each space job the home runs once, as its newest install that is on sets it. */
async function homeJobs(ctx: AppContext, home: string, names: readonly string[] | undefined): Promise<{ run: Install[]; without: string[] }> {
  const all = names ? await installsOfTemplates(ctx.db, home, names) : await liveInstalls(ctx.db, home);
  const live = all.filter((i) => !i.removedAt);
  const missing = (names ?? []).filter((n) => !live.some((i) => i.template === n));
  if (missing.length) throw badRequest(`no job ${missing.join(', ')} is installed here; name jobs this hub runs, or leave jobs out for every one`);
  const by = new Map<string, Install>();
  const without: string[] = [];
  for (const i of live) {
    if (i.mode === 'workspace') by.set(i.template, i);
    else if (!without.some((w) => w.startsWith(`${i.template}:`))) without.push(`${i.template}: a ${i.mode} job runs on a real person's own sign-in, which nobody made up has`);
  }
  return { run: [...by.values()], without };
}

/** Opens a proving space for the caller and answers what runs in it. */
export async function openSpace(ctx: AppContext, p: Principal, input: { readonly item?: string | undefined; readonly jobs?: readonly string[] | undefined } = {}): Promise<Opened> {
  mayOpen(p);
  const { run, without } = await homeJobs(ctx, p.orgId, input.jobs);
  const id = provingId(p.orgId);
  const proving: Proving = { by: p.userId, item: input.item ?? null, usedAt: new Date().toISOString() };
  await ctx.db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtext('vantage.proving.' || $1))", [p.orgId]);
    const open = await spacesOf(tx, p.orgId);
    const own = open.filter((s) => s.by === p.userId);
    if (own.length >= OWN_MAX) throw conflict(`you hold ${own.length} proving spaces (${own.map((s) => s.id).join(', ')}); close one first`);
    if (open.length >= OPEN_MAX) throw conflict(`${open.length} proving spaces are open, the most this hub keeps; one frees up when its check closes it, or after ${UNUSED_HOURS} hours unused`);
    // It runs under its home's own rules, so what a check proves there holds here.
    await tx.query("insert into orgs (id, name, slug, settings) select $2, 'Proving space', $2, (coalesce(settings, '{}'::jsonb) - 'title-backlog-lease') || jsonb_build_object('proving', $3::jsonb) from orgs where id = $1", [p.orgId, id, JSON.stringify(proving)]);
    await tx.query('insert into job_settings (org_id, models, strongest, cap, set_by) select $2, models, strongest, cap, set_by from job_settings where org_id = $1', [p.orgId, id]);
  });
  try {
    const jobs = await furnish(ctx, id, run, without);
    ctx.log.info('proving.opened', { space: id, by: p.userId, item: proving.item, jobs });
    return { id, jobs, without };
  } catch (err) {
    await wipe(ctx, id);
    throw err;
  }
}

/** Makes the space's people, its program, and its jobs. */
async function furnish(ctx: AppContext, id: string, run: readonly Install[], without: string[]): Promise<string[]> {
  for (const [subject, name] of [['ada', 'Ada Example'], ['bob', 'Bob Example']] as const) {
    const made = await ensureUser(ctx.db, ctx.log, id, { subject, email: `${subject}@example.com`, name });
    if (subject === 'ada') await ctx.db.query("update users set system_role = 'platform' where id = $1", [made.user.id]);
  }
  const ada = await asPerson(ctx, id, 'ada');
  const jobs: string[] = [];
  try {
    const space = await createTeamWorkspace(ctx, ada.principal, ada.principal.userId, { name: 'Shop', slug: 'shop' });
    await listsFor(ctx, space.id);
    const said = [
      await ada.call('vantage_workspaces', { action: 'members', slug: 'shop', members: [{ who: 'bob@example.com', role: 'author' }] }),
      await ada.call('vantage_write', { writes: [{ address: 'scopes', text: SCOPES }], message: 'The made-up estate' }),
      await ada.call('vantage_write', { writes: KINDS, message: 'How the shop tracks work' }),
    ];
    const refused = said.find((a) => a.isError);
    if (refused) throw new Error(`the proving space could not be made: ${refused.text}`);
    const ws = (await workspaceBySlug(ctx.db, id, 'shop'))!;
    for (const i of run) {
      try {
        const { acts, model, budget, guidance, trigger } = i;
        const made = await installInto(ctx, ada.principal, ws, await templateOf(ctx, ada.principal, i.template), { acts, model, budget, guidance, trigger: TriggerSchema.parse(trigger), ...(trigger.on === 'triage' ? { outside: i.outside } : {}) });
        await switchInstall(ctx, ada.principal, made.id, true);
        jobs.push(i.template);
      } catch (err) {
        without.push(`${i.template}: ${(err as Error).message}`);
      }
    }
  } finally {
    await ada.close();
  }
  return jobs;
}

/** Wipes each space nobody used for UNUSED_HOURS, and each whose item closed; answers how many. */
export async function sweepSpaces(ctx: AppContext, home: string, now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - UNUSED_HOURS * 3_600_000).toISOString();
  let gone = 0;
  for (const s of await spacesOf(ctx.db, home)) {
    const closed = s.item ? await ctx.db.query("select 1 from items where org_id = $1 and key = $2 and class = 'done'", [home, s.item]) : [];
    if (s.usedAt >= before && !closed.length) continue;
    await wipe(ctx, s.id);
    gone++;
  }
  return gone;
}
