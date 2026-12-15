/**
 * A space's shared dashboards as setup (VAN-5058, VAN-3179 point 8): a
 * dashboard shows as a tab in every member's home, and one nobody opened
 * in the window is unused; the hub keeps the last day each was opened. A
 * widget names an item, a program, or an Orrery query or action, never a
 * stage or a field, so a kind's save breaks no dashboard.
 */
import { dayOf } from '../day.ts';
import { dashboardHref } from '../dashboards/write.ts';
import { OVERVIEW } from '../dashboards/model.ts';
import type { WorkspaceKind } from '../authz.ts';
import type { SetupReader } from './readers.ts';

export const dashboardsReader: SetupReader = {
  what: 'dashboard',
  async unused(db, orgId, space, since) {
    // The Overview is the space's own page, never unused.
    const rows = await db.query<{ slug: string; name: string; opened_at: Date | null; kind: WorkspaceKind }>('select d.slug, d.name, d.opened_at, w.kind from dashboards d join workspaces w on w.id = d.workspace_id where d.org_id = $1 and d.workspace_id = $2 and d.slug <> $4 and coalesce(d.opened_at, d.created_at) < $3 order by lower(d.name), d.slug', [orgId, space.id, since, OVERVIEW]);
    return rows.map((r) => ({ what: 'dashboard', name: r.name, href: dashboardHref({ slug: space.slug, kind: r.kind }, r.slug), ...(r.opened_at ? { last: dayOf(r.opened_at) } : {}), remove: { dashboard: r.slug } }));
  },
};
