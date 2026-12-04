/**
 * The mark an area leaves on an agent run (VAN-2023). A run that reads a
 * person's restricted area writes nowhere but a restricted workspace from
 * then on, so what it learned there never lands in a place more people
 * read. The mark fences where words land, never where a thing leaves
 * from: a marked run still moves a thing into a restricted workspace
 * (VAN-2025). Its person clears the mark in their own session, and says why;
 * the audit log keeps the why.
 */
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { isAgent, runOf, type Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden } from '../http.ts';
import { RESTRICTED, type WorkspaceRow } from '../authz.ts';
import { inSession } from './area.ts';

/** Whether a caller's reads mark its run: an agent, or an automation token. A person in their own browser leaves no mark. */
export const marks = (p: Principal): boolean => isAgent(p) || p.token?.kind === 'automation';

/** Marks the run when what it opens to read is an area. */
export async function markRead(db: Db, p: Principal, ws: Pick<WorkspaceRow, 'id' | 'area_of'>): Promise<void> {
  if (!ws.area_of || !marks(p)) return;
  await db.query('insert into run_marks (org_id, run, area_id) values ($1, $2, $3) on conflict do nothing', [p.orgId, runOf(p), ws.id]);
}

/** The areas a run read, by slug. */
async function marked(db: Db, p: Principal): Promise<string[]> {
  const rows = await db.query<{ slug: string }>('select w.slug from run_marks m join workspaces w on w.id = m.area_id where m.org_id = $1 and m.run = $2 order by w.slug', [p.orgId, runOf(p)]);
  return rows.map((r) => r.slug);
}

/** Refuses a marked run's write to a workspace that is not restricted. */
export async function fenceWrite(db: Db, p: Principal, ws: Pick<WorkspaceRow, 'level' | 'slug'>): Promise<void> {
  if (ws.level === RESTRICTED || !marks(p)) return;
  const areas = await marked(db, p);
  if (!areas.length) return;
  throw forbidden(`this run read ${areas.join(', ')}, a restricted area, so it writes only there: write it in ${areas[0]}, or move a thing there (a move into a restricted workspace is still allowed). Your person can clear the mark in their own session: vantage_workspaces action unmark, slug ${areas[0]}, and why`);
}

/** Clears a run's mark from one area: its person only, in their own session, saying why. */
export async function unmark(db: Db, log: Logger, p: Principal, area: Pick<WorkspaceRow, 'id' | 'slug' | 'area_of' | 'owner_user_id'>, why: string | undefined): Promise<string> {
  if (!area.area_of || area.owner_user_id !== p.userId) throw forbidden(`${area.slug} is not your restricted area`);
  if (!inSession(p)) throw forbidden('a mark is cleared only in your own session, never by a background run');
  if (!why?.trim()) throw badRequest('say why the mark comes off (why): it is kept in the audit log');
  const gone = await db.query('delete from run_marks where org_id = $1 and run = $2 and area_id = $3 returning run', [p.orgId, runOf(p), area.id]);
  await audit(db, log, { orgId: p.orgId, who: p.userId, what: 'area.unmark', surface: p.surface, target: `workspace:${area.id}`, details: { run: runOf(p), why: why.trim(), cleared: gone.length > 0 } });
  return gone.length ? `this run may write outside ${area.slug} again` : `this run carried no mark from ${area.slug}`;
}
