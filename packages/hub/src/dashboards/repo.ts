/** The dashboards table (migration 0212): one row a dashboard, its widgets in order as JSON. */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { usedByOther } from '../badges/did.ts';
import { randomId } from '../crypto.ts';
import { filtersOf, OVERVIEW, type DashboardText, type DashboardWidget } from './model.ts';
import { type DashboardFilters } from './range.ts';

export interface DashboardRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly slug: string;
  readonly name: string;
  readonly widgets: readonly DashboardWidget[];
  /** Its time range and its choices (VAN-5072). */
  readonly filters: DashboardFilters;
  readonly updated_at: Date;
}

const COLUMNS = 'id, workspace_id, slug, name, widgets, filters, updated_at';

/** The dashboards in these workspaces, oldest first in each. */
export async function dashboardsIn(db: Db, workspaceIds: readonly string[]): Promise<DashboardRow[]> {
  if (!workspaceIds.length) return [];
  return db.query<DashboardRow>(`select ${COLUMNS} from dashboards where workspace_id = any($1::text[]) order by created_at, slug`, [workspaceIds]);
}

export const dashboardAt = (db: Db, workspaceId: string, slug: string): Promise<DashboardRow | undefined> => maybe<DashboardRow>(db, `select ${COLUMNS} from dashboards where workspace_id = $1 and slug = $2`, [workspaceId, slug]);

export async function insertDashboard(db: Db, o: { readonly orgId: string; readonly workspaceId: string; readonly slug: string; readonly by: string | null }, d: DashboardText): Promise<DashboardRow> {
  const [row] = await db.query<DashboardRow>(`insert into dashboards (id, org_id, workspace_id, slug, name, widgets, filters, created_by) values ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8) returning ${COLUMNS}`, [randomId(), o.orgId, o.workspaceId, o.slug, d.name, JSON.stringify(d.widgets), JSON.stringify(filtersOf(d)), o.by]);
  return row!;
}

export async function updateDashboard(db: Db, id: string, d: DashboardText): Promise<DashboardRow> {
  const [row] = await db.query<DashboardRow>(`update dashboards set name = $2, widgets = $3::jsonb, filters = $4::jsonb, updated_at = clock_timestamp() where id = $1 returning ${COLUMNS}`, [id, d.name, JSON.stringify(d.widgets), JSON.stringify(filtersOf(d))]);
  return row!;
}

/** Notes that someone opened it, at most once a day, so a board nobody opens can show as unused. */
export async function markOpened(db: Db, id: string, by: string | null): Promise<void> {
  await db.query(
    `with opened as (update dashboards set opened_at = now() where id = $1 and (opened_at is null or opened_at < now() - interval '1 day')),
     ${usedByOther('dashboard-opened', 'select id, org_id, created_by as maker from dashboards where id = $1', '$2')}`,
    [id, by],
  );
}

export async function deleteDashboard(db: Db, id: string): Promise<void> {
  await db.query('delete from dashboards where id = $1', [id]);
}

/** A slug no dashboard in the workspace holds yet, and never the Overview's: the one given, else it with a number after it. */
export async function freeSlug(db: Db, workspaceId: string, slug: string): Promise<string> {
  const taken = new Set([OVERVIEW, ...(await db.query<{ slug: string }>('select slug from dashboards where workspace_id = $1 and (slug = $2 or slug like $3)', [workspaceId, slug, `${slug}-%`])).map((r) => r.slug)]);
  if (!taken.has(slug)) return slug;
  for (let n = 2; ; n++) if (!taken.has(`${slug}-${n}`)) return `${slug}-${n}`;
}
