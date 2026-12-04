/** What the job pages read: the installs a reader holds a switch on, or every install for the admin, each with its meter. */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { jobSettings, liveInstalls } from '../jobs/install.ts';
import { jobTemplates } from '../jobs/templates.ts';
import { liveRules } from '../jobs/rules.ts';
import { actCounts } from '../desk/acts.ts';
import { addressesOf, metered } from '../jobs/view.ts';
import type { AdminJobsModel, JobsModel } from './jobs.ts';

/** Your jobs: the personal jobs that name the reader, and every job in a space they own. */
export async function jobsData(ctx: AppContext, p: Principal, consent?: JobsModel['consent']): Promise<Omit<JobsModel, keyof import('./settings-nav.ts').SettingsFrame>> {
  const owned = await ctx.db.query<{ id: string; slug: string }>('select id, slug from workspaces where org_id = $1 and owner_user_id = $2 and disabled_at is null', [p.orgId, p.userId]);
  const ownedIds = new Set(owned.map((w) => w.id));
  const all = (await liveInstalls(ctx.db, p.orgId)).filter((i) => ownedIds.has(i.workspaceId) || i.people.some((x) => x.user === p.userId));
  const [read, settings, me, stopped] = await Promise.all([
    metered(ctx, p.orgId, all),
    jobSettings(ctx.db, p.orgId),
    addressesOf(ctx, [p.userId]),
    ctx.db.query<{ slug: string }>('select w.slug from job_holds h join workspaces w on w.id = h.workspace_id where h.workspace_id = any($1::text[])', [[...ownedIds]]),
  ]);
  return { installs: read.installs, catalog: read.catalog, ...(read.error ? { error: read.error } : {}), me: me.get(p.userId) ?? '', owns: new Set(owned.map((w) => w.slug)), stopped: new Set(stopped.map((r) => r.slug)), settings, ...(consent ? { consent } : {}) };
}

/** Jobs for the admin: every install with its meter, the templates to install, and the workspaces to install into. */
export async function adminJobsData(ctx: AppContext, p: Principal): Promise<Omit<AdminJobsModel, keyof import('./admin-kit.ts').AdminFrame>> {
  const [read, templates, settings, targets, rules, acts] = await Promise.all([
    metered(ctx, p.orgId, await liveInstalls(ctx.db, p.orgId)),
    jobTemplates(ctx, p),
    jobSettings(ctx.db, p.orgId),
    ctx.db.query<{ slug: string; name: string }>('select slug, name from workspaces where org_id = $1 and disabled_at is null order by kind desc, name', [p.orgId]),
    liveRules(ctx.db, p.orgId),
    actCounts(ctx.db, p.orgId),
  ]);
  return { installs: read.installs, catalog: read.catalog, ...(read.error ? { error: read.error } : {}), ...(templates ? { templates } : {}), settings, targets, rules, acts };
}
