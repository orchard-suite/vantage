/**
 * The mark an area leaves on an agent run (VAN-2023, VAN-2025). A run that
 * reads an area that protects, or writes into one, holds what is there, so
 * from then on it writes only into the areas it touched and its person's
 * own area: never into an open space, nor into a restricted space whose
 * readers the area never cleared. The mark fences where words land, never
 * where a thing leaves from: a marked run still moves a thing into the
 * area. A run's words carry its mark: a journal turn it sent is read only
 * by naming the area, which marks the reader (`journal/turns.ts`). A mark
 * binds one conversation, never a host, a device, or an agent: only a run
 * the call names, or its connection's session, holds one, so an agent's
 * call that names neither is refused at an area (VAN-2042). Its person clears the mark in their own session, and says why;
 * the audit log keeps the why. A mark keeps the call that set it, so the
 * refusal names the read, and it cites the guide topic that explains the
 * mark (VANW-914).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden } from '../http.ts';
import { RUN_HEADER } from '@vantage/mcp';
import { RESTRICTED, type WorkspaceRow } from '../authz.ts';
import { inSession, personalArea, type AreaShape } from './area.ts';

/** Whether a caller's reads mark its run: an agent, or an automation token. A person in their own browser leaves no mark. */
export const marks = (p: Principal): boolean => isAgent(p) || p.token?.kind === 'automation';

/**
 * The conversation a caller's mark is held on: the run it names, else its
 * connection's session. None for a call that names neither, whose run would
 * be its agent's or its person's, shared by every conversation on the
 * machine: such a run never holds a mark, and is never fenced by one.
 */
export const markedRun = (p: Pick<Principal, 'run' | 'session'>): string | undefined => p.run ?? p.session;

/** The guide topic that explains the mark. */
export const MARK_TOPIC = 'who-reads-a-workspace-its-level-and-its-work-kind';

/** The longest a call is kept as the read that set a mark. */
const READ_CHARS = 160;

const calls = new AsyncLocalStorage<string>();

/** Runs `fn` as one call, named as a refusal quotes it (`vantage_outline ada/private`); a mark set inside keeps the name. */
export function asCall<T>(name: string, fn: () => T): T {
  return calls.run(name.length > READ_CHARS ? `${name.slice(0, READ_CHARS - 3)}...` : name, fn);
}

/** The hub tool the call in hand is, by name (`vantage_write`); undefined for a call that is no tool's, such as a page's own. */
export const calledTool = (): string | undefined => calls.getStore()?.match(/^(?:vantage_tool )?(vantage_\w+)/)?.[1];

/** Marks the run when what it opens, to read or to write, is an area that protects, keeping the first call that touched it. */
export async function markRead(db: Db, p: Principal, ws: Pick<WorkspaceRow, 'id' | 'area_of' | 'level' | 'slug'>): Promise<void> {
  if (!ws.area_of || ws.level !== RESTRICTED || !marks(p)) return;
  const run = markedRun(p);
  // A mark binds one conversation: a call that names none would mark every conversation on its machine, so it does not open the area (VAN-2042).
  if (!run) throw forbidden(`${ws.slug} is a restricted area, and it marks the conversation that opens it, so a call must name its conversation: send its session id as the run (the ${RUN_HEADER} header) and call again (guide#${MARK_TOPIC})`);
  await db.query('insert into run_marks (org_id, run, area_id, read) values ($1, $2, $3, $4) on conflict do nothing', [p.orgId, run, ws.id, calls.getStore() ?? null]);
}

/** The areas a run touched, by id and slug, each with the call that first touched it. */
export async function marked(db: Db, orgId: string, run: string): Promise<{ id: string; slug: string; read: string | null }[]> {
  return db.query<{ id: string; slug: string; read: string | null }>('select w.id, w.slug, m.read from run_marks m join workspaces w on w.id = m.area_id where m.org_id = $1 and m.run = $2 order by m.at, w.slug', [orgId, run]);
}

/** Refuses a marked run's write anywhere but the areas it touched and its person's own area (VAN-2025). */
export async function fenceWrite(db: Db, p: Principal, ws: Pick<WorkspaceRow, 'id' | 'slug'> & AreaShape): Promise<void> {
  const run = markedRun(p);
  if (!marks(p) || !run) return;
  const areas = await marked(db, p.orgId, run);
  const first = areas[0];
  if (!first) return;
  if (areas.some((a) => a.id === ws.id) || (personalArea(ws) && ws.owner_user_id === p.userId)) return;
  const read = areas.map((a) => (a.read ? `${a.slug} (by ${a.read})` : a.slug)).join(', ');
  throw forbidden(`this run touched ${read}, a restricted area, so it writes only there and in your person's own restricted area: write it in ${first.slug}, or move a thing there. Nothing waits on the app: your person, or the area's steward, clears the mark when they agree, in their own session, with vantage_workspaces action unmark, slug ${first.slug}, and why (guide#${MARK_TOPIC})`);
}

/** Clears a run's mark from one area: its person, or a space's area's steward, in their own session, saying why. */
export async function unmark(db: Db, log: Logger, p: Principal, area: Pick<WorkspaceRow, 'id' | 'slug' | 'area_of' | 'owner_user_id' | 'steward_user_id'>, why: string | undefined): Promise<string> {
  if (!area.area_of || (area.owner_user_id ?? area.steward_user_id) !== p.userId) throw forbidden(`${area.slug} is not your restricted area, nor an area you steward`);
  if (!inSession(p)) throw forbidden('a mark is cleared only in your own session, never by a background run');
  if (!why?.trim()) throw badRequest('say why the mark comes off (why): it is kept in the audit log');
  const run = markedRun(p);
  const gone = run ? await db.query('delete from run_marks where org_id = $1 and run = $2 and area_id = $3 returning run', [p.orgId, run, area.id]) : [];
  await audit(db, log, { orgId: p.orgId, who: p.userId, what: 'area.unmark', surface: p.surface, target: `workspace:${area.id}`, details: { run: run ?? null, why: why.trim(), cleared: gone.length > 0 } });
  return gone.length ? `this run may write outside ${area.slug} again` : `this run carried no mark from ${area.slug}`;
}
