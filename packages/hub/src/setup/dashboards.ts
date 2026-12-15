/**
 * A space's shared dashboards as setup (VAN-5058, VAN-3179 point 8): a
 * dashboard shows as a tab in every member's home, and one nobody opened
 * in the window is unused; the hub keeps the last day each was opened. A
 * widget names an item, a program, or an Orrery query or action, never a
 * stage or a field, so a kind's save breaks no dashboard.
 */
import { dayOf } from '../day.ts';
import { dashboardHref } from '../dashboards/write.ts';
import type { SetupReader } from './readers.ts';

export const dashboardsReader: SetupReader = {
  what: 'dashboard',
  async unused(db, orgId, space, since) {
    const rows = await db.query<{ slug: string; name: string; opened_at: Date | null }>('select slug, name, opened_at from dashboards where org_id = $1 and workspace_id = $2 and coalesce(opened_at, created_at) < $3 order by lower(name), slug', [orgId, space.id, since]);
    return rows.map((r) => ({ what: 'dashboard', name: r.name, href: dashboardHref(space.slug, r.slug), ...(r.opened_at ? { last: dayOf(r.opened_at) } : {}), remove: { dashboard: r.slug } }));
  },
};
