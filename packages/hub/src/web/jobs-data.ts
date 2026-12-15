/** What the job pages read: the installs a reader holds a switch on, a space's jobs, or every install for the admin, each with its meter. */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { heldWorkspace, jobSettings, liveInstalls, pickable, type JobSettings } from '../jobs/install.ts';
import { lastRuns, type LastRun } from '../jobs/last-run.ts';
import { isWorkspaceOwner, type AccessibleWorkspace } from '../authz.ts';
import { jobTemplates, type JobTemplate } from '../jobs/templates.ts';
import { liveRules, type Rule } from '../jobs/rules.ts';
import { actCounts, type ActCount } from '../desk/acts.ts';
import { addressesOf, metered, type MeteredInstall } from '../jobs/view.ts';
import { can } from '../roles.ts';

interface Metered {
  readonly installs: readonly MeteredInstall[];
  readonly catalog: boolean;
  readonly error?: string;
}

export interface JobsData extends Metered {
  readonly me: string;
  /** The workspaces the reader owns, by slug: their workspace jobs and their stop. */
  readonly owns: ReadonlySet<string>;
  readonly stopped: ReadonlySet<string>;
  readonly settings: JobSettings;
  readonly last: ReadonlyMap<string, LastRun>;
}

export interface AdminJobsData extends Metered {
  /** The templates the catalog offers, or why it did not answer; undefined with no catalog. */
  readonly templates?: { readonly templates: readonly JobTemplate[]; readonly error?: string };
  readonly targets: readonly { readonly slug: string; readonly name: string }[];
  readonly settings: JobSettings;
  /** The rules that install a template into every workspace of a kind (VAN-3112). */
  readonly rules: readonly Rule[];
  /** What became of each template's moves for people (VAN-5022). */
  readonly acts: ReadonlyMap<string, ActCount>;
  /** The admin, by address: the reader a personal job's row acts for. */
  readonly me: string;
  /** Each install's last run, for each person a personal job serves. */
  readonly last: ReadonlyMap<string, LastRun>;
  /** The workspaces whose owner stopped every job, by slug. */
  readonly stopped: ReadonlySet<string>;
}

export interface SpaceJobsData extends Metered {
  readonly slug: string;
  readonly me: string;
  /** The reader owns the space or acts in the Jobs room: they hold its workspace jobs. */
  readonly holds: boolean;
  readonly admin: boolean;
  /** Its owner stopped every job here. */
  readonly stopped: boolean;
  readonly models: readonly string[];
  readonly last: ReadonlyMap<string, LastRun>;
}

/** Your jobs: the personal jobs that name the reader, and every job in a space they own. */
export async function jobsData(ctx: AppContext, p: Principal): Promise<JobsData> {
  const owned = await ctx.db.query<{ id: string; slug: string }>('select id, slug from workspaces where org_id = $1 and owner_user_id = $2 and disabled_at is null', [p.orgId, p.userId]);
  const ownedIds = new Set(owned.map((w) => w.id));
  const all = (await liveInstalls(ctx.db, p.orgId)).filter((i) => ownedIds.has(i.workspaceId) || i.people.some((x) => x.user === p.userId));
  const [read, settings, me, stopped, last] = await Promise.all([
    metered(ctx, p.orgId, all),
    jobSettings(ctx.db, p.orgId),
    addressesOf(ctx, [p.userId]),
    ctx.db.query<{ slug: string }>('select w.slug from job_holds h join workspaces w on w.id = h.workspace_id where h.workspace_id = any($1::text[])', [[...ownedIds]]),
    lastRuns(ctx, p.orgId, all, p.userId),
  ]);
  return { last, installs: read.installs, catalog: read.catalog, ...(read.error ? { error: read.error } : {}), me: me.get(p.userId) ?? '', owns: new Set(owned.map((w) => w.slug)), stopped: new Set(stopped.map((r) => r.slug)), settings };
}

/** Jobs for the admin: every install with its meter and last runs, the templates to install, the workspaces to install into, and which stopped their jobs. */
export async function adminJobsData(ctx: AppContext, p: Principal): Promise<AdminJobsData> {
  // A live template is no job: the admin installs and reads one from Sprout's tools.
  const all = (await liveInstalls(ctx.db, p.orgId)).filter((i) => i.mode !== 'live');
  const [read, templates, settings, targets, rules, acts, me, last, stopped] = await Promise.all([
    metered(ctx, p.orgId, all),
    jobTemplates(ctx, p),
    jobSettings(ctx.db, p.orgId),
    ctx.db.query<{ slug: string; name: string }>('select slug, name from workspaces where org_id = $1 and disabled_at is null order by kind desc, name', [p.orgId]),
    liveRules(ctx.db, p.orgId),
    actCounts(ctx.db, p.orgId),
    addressesOf(ctx, [p.userId]),
    lastRuns(ctx, p.orgId, all, null),
    ctx.db.query<{ slug: string }>('select w.slug from job_holds h join workspaces w on w.id = h.workspace_id where w.org_id = $1', [p.orgId]),
  ]);
  return { installs: read.installs, catalog: read.catalog, ...(read.error ? { error: read.error } : {}), ...(templates ? { templates } : {}), settings, targets, rules, acts, me: me.get(p.userId) ?? '', last, stopped: new Set(stopped.map((r) => r.slug)) };
}

/** One space's jobs: its workspace jobs, its live templates, and its personal jobs that serve the reader, or every one for whoever reads the Jobs room, each with its last run. */
export async function spaceJobsData(ctx: AppContext, p: Principal, ws: AccessibleWorkspace): Promise<SpaceJobsData> {
  const all = (await liveInstalls(ctx.db, p.orgId, ws.id)).filter((i) => can(p, 'jobs', 'read') || i.mode !== 'personal' || i.people.some((x) => x.user === p.userId));
  const [read, settings, me, held, last] = await Promise.all([metered(ctx, p.orgId, all), jobSettings(ctx.db, p.orgId), addressesOf(ctx, [p.userId]), heldWorkspace(ctx.db, ws.id), lastRuns(ctx, p.orgId, all, can(p, 'jobs', 'read') ? null : p.userId)]);
  return { slug: ws.slug, installs: read.installs, catalog: read.catalog, ...(read.error ? { error: read.error } : {}), me: me.get(p.userId) ?? '', holds: isWorkspaceOwner(p, ws) || can(p, 'jobs', 'act'), admin: can(p, 'jobs', 'act'), stopped: held !== undefined, models: pickable(settings), last };
}
