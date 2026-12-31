/**
 * A space's dashboard shared with people outside the space (VAN-5079):
 * a bundle holds it by its space and slug, as VAN-2012 widens every
 * thing, and a reader of that bundle opens that dashboard alone, to read.
 * Nothing else of the space opens to them, and each widget on it reads as
 * them. A space that protects what it holds, or is marked sensitive,
 * shares no dashboard.
 */
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace, workspaceBySlug, type AccessibleWorkspace, type WorkspaceRow } from '../authz.ts';
import { mayLeaveSql } from '../areas/area.ts';
import { HttpError } from '../http.ts';
import { liveWorkspace } from '../in-service.ts';

type Reader = Pick<Principal, 'userId' | 'teamIds'>;

/** A space that may share a dashboard: live, neither restricted nor an area, and not marked sensitive. */
const SHARES = (w: string): string => `${liveWorkspace(w)} and ${mayLeaveSql(w)} and not exists (select 1 from sensitive_marks s where s.target_kind = 'workspace' and s.target_id = ${w}.id)`;

/** Whether a bundle the reader reads holds this dashboard of a space that may share it. */
async function bundleHoldsDashboard(db: Db, p: Reader, workspaceId: string, slug: string): Promise<boolean> {
  const rows = await db.query<{ x: number }>(
    `select 1 as x from bundle_members m join workspaces w on w.id = m.workspace_id
      where m.kind = 'dashboard' and m.workspace_id = $1 and m.target = $2 and ${SHARES('w')}
        and m.bundle_id in (select id from bundles_of($3, $4::text[])) limit 1`,
    [workspaceId, slug, p.userId, [...p.teamIds]],
  );
  return rows.length > 0;
}

/**
 * The space a dashboard lives in, to read that dashboard: the reader's
 * own way in, or, when a bundle of theirs holds it, the bundle's, as a
 * viewer that opens nothing else there.
 */
export async function spaceOfDashboard(db: Db, p: Principal, workspace: string, slug: string): Promise<AccessibleWorkspace> {
  try {
    return await requireWorkspace(db, p, workspace, 'viewer');
  } catch (err) {
    if (!(err instanceof HttpError) || (err.status !== 403 && err.status !== 404)) throw err;
    const row = await workspaceBySlug(db, p.orgId, workspace);
    if (!row || !(await bundleHoldsDashboard(db, p, row.id, slug))) throw err;
    return { ...row, role: 'viewer', granted: 'viewer', mirror_live: false, through: 'bundle' };
  }
}

/**
 * The dashboards that show as tabs beside the reader's Today through a
 * bundle: one whose audience names them, or their team, or one they
 * joined, and the bundles those hold. A bundle open to a whole scope or
 * the organization fills no one's tabs until they join it.
 */
export async function bundleTabs(db: Db, p: Reader): Promise<{ readonly ws: WorkspaceRow; readonly slug: string }[]> {
  const rows = await db.query<WorkspaceRow & { dashboard: string }>(
    `with recursive mine(id, d) as (
       select b.id, 0 from bundles b
        where b.id in (select id from bundles_of($1, $2::text[]))
          and (exists (select 1 from jsonb_array_elements(b.audience) e where (e->>'kind' = 'user' and e->>'id' = $1) or (e->>'kind' = 'team' and e->>'id' = any($2::text[])))
               or exists (select 1 from bundle_people bp where bp.bundle_id = b.id and bp.user_id = $1 and bp.kind = 'joined'))
       union select m.target, r.d + 1 from bundle_members m join mine r on m.bundle_id = r.id where m.kind = 'bundle' and r.d < 16
     )
     select distinct on (w.id, m.target) w.*, m.target as dashboard
       from bundle_members m join workspaces w on w.id = m.workspace_id
      where m.kind = 'dashboard' and m.bundle_id in (select id from mine) and ${SHARES('w')}
      order by w.id, m.target`,
    [p.userId, [...p.teamIds]],
  );
  return rows.map(({ dashboard, ...ws }) => ({ ws, slug: dashboard }));
}
