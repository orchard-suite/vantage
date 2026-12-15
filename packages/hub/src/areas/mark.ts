/**
 * The mark an area leaves on an agent run (VAN-2023). A run that reads a
 * person's restricted area writes nowhere but a restricted workspace from
 * then on, so what it learned there never lands in a place more people
 * read. The mark fences where words land, never where a thing leaves
 * from: a marked run still moves a thing into a restricted workspace
 * (VAN-2025). Its person clears the mark in their own session, and says why;
 * the audit log keeps the why. A mark keeps the call that set it, so the
 * refusal names the read, and it cites the guide topic that explains the
 * mark (VANW-914).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { isAgent, runOf, type Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden } from '../http.ts';
import { RESTRICTED, type WorkspaceRow } from '../authz.ts';
import { inSession } from './area.ts';

/** Whether a caller's reads mark its run: an agent, or an automation token. A person in their own browser leaves no mark. */
export const marks = (p: Principal): boolean => isAgent(p) || p.token?.kind === 'automation';

/** The guide topic that explains the mark. */
export const MARK_TOPIC = 'who-reads-a-workspace-its-level-and-its-work-kind';

/** The longest a call is kept as the read that set a mark. */
const READ_CHARS = 160;

const calls = new AsyncLocalStorage<string>();

/** Runs `fn` as one call, named as a refusal quotes it (`vantage_outline ada/private`); a mark set inside keeps the name. */
export function asCall<T>(name: string, fn: () => T): T {
  return calls.run(name.length > READ_CHARS ? `${name.slice(0, READ_CHARS - 3)}...` : name, fn);
}

/** Marks the run when what it opens to read is an area, keeping the first call that read it. */
export async function markRead(db: Db, p: Principal, ws: Pick<WorkspaceRow, 'id' | 'area_of' | 'level'>): Promise<void> {
  if (!ws.area_of || ws.level !== RESTRICTED || !marks(p)) return;
  await db.query('insert into run_marks (org_id, run, area_id, read) values ($1, $2, $3, $4) on conflict do nothing', [p.orgId, runOf(p), ws.id, calls.getStore() ?? null]);
}

/** The areas a run read, by slug, each with the call that first read it. */
async function marked(db: Db, p: Principal): Promise<{ slug: string; read: string | null }[]> {
  return db.query<{ slug: string; read: string | null }>('select w.slug, m.read from run_marks m join workspaces w on w.id = m.area_id where m.org_id = $1 and m.run = $2 order by m.at, w.slug', [p.orgId, runOf(p)]);
}

/** Refuses a marked run's write to a workspace that is not restricted. */
export async function fenceWrite(db: Db, p: Principal, ws: Pick<WorkspaceRow, 'level' | 'slug'>): Promise<void> {
  if (ws.level === RESTRICTED || !marks(p)) return;
  const areas = await marked(db, p);
  const first = areas[0];
  if (!first) return;
  const read = areas.map((a) => (a.read ? `${a.slug} (by ${a.read})` : a.slug)).join(', ');
  throw forbidden(`this run read ${read}, a restricted area, so it writes only there: write it in ${first.slug}, or move a thing there (a move into a restricted space is still allowed). Nothing waits on the app: your person, or the area's steward, clears the mark when they agree, in their own session, with vantage_workspaces action unmark, slug ${first.slug}, and why (guide#${MARK_TOPIC})`);
}

/** Clears a run's mark from one area: its person, or a space's area's steward, in their own session, saying why. */
export async function unmark(db: Db, log: Logger, p: Principal, area: Pick<WorkspaceRow, 'id' | 'slug' | 'area_of' | 'owner_user_id' | 'steward_user_id'>, why: string | undefined): Promise<string> {
  if (!area.area_of || (area.owner_user_id ?? area.steward_user_id) !== p.userId) throw forbidden(`${area.slug} is not your restricted area, nor an area you steward`);
  if (!inSession(p)) throw forbidden('a mark is cleared only in your own session, never by a background run');
  if (!why?.trim()) throw badRequest('say why the mark comes off (why): it is kept in the audit log');
  const gone = await db.query('delete from run_marks where org_id = $1 and run = $2 and area_id = $3 returning run', [p.orgId, runOf(p), area.id]);
  await audit(db, log, { orgId: p.orgId, who: p.userId, what: 'area.unmark', surface: p.surface, target: `workspace:${area.id}`, details: { run: runOf(p), why: why.trim(), cleared: gone.length > 0 } });
  return gone.length ? `this run may write outside ${area.slug} again` : `this run carried no mark from ${area.slug}`;
}
