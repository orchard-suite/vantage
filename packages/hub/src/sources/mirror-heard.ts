/**
 * A mirror reads a ticket when its tracker says it changed (VAN-3076,
 * Orchard decision 1008, point 6). The tracker's change event reaches the
 * event door, from the estate's forwarder on its broker or from any app an
 * admin registered; it names the site and the tickets, and nothing in it is
 * placed. The hub keeps which tickets each live mirror heard of and queues
 * a run of the mirror's connector, which reads those tickets again from the
 * tracker and writes them as any run does.
 * A mirror that heard an event lately reads on events, and its timed read is
 * the net: it runs every NET_MINUTES, reads every ticket changed since the
 * net before, and reports each change no event named as a missed event. A
 * mirror whose tracker sends no events keeps the timed read as it was.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import type { Ticket } from '@vantage/connectors';
import { queueConnectorRun, runRefusal } from './runs.ts';
import { sourceById } from './repo.ts';

/** The tracker's event that tickets changed: data `{ site, keys }`. */
export const TRACKER_EVENT = 'vantage.tracker.changed';

/** Minutes between the net's reads of a mirror that reads on events. */
export const NET_MINUTES = 60;

/** Hours since its last event that a mirror still counts as one that hears its tracker. */
const HEARS_HOURS = 24;

/** Days a heard ticket is kept, read or not: the window a missed change is judged in. */
const KEPT_DAYS = 7;

/** Minutes a tracker's clock may run ahead of the hub's when an event is matched to a change. */
const SKEW_MINUTES = 2;

/** The most heard tickets one run is asked to read; the rest wait for the next run or the net. */
const READ_AT_ONCE = 500;

/** A ticket key: the project's key, a dash, and its number. */
const KEY = /^([A-Z][A-Z0-9_]*)-\d+$/;

const siteOf = (url: string): string => url.trim().replace(/\/+$/, '').toLowerCase();

/** Keeps the tickets an event named for each live mirror of their project, and queues a run of each mirror's connector; answers how many mirrors heard. */
export async function hearTickets(ctx: AppContext, orgId: string, site: string, keys: readonly string[]): Promise<{ mirrors: number; tickets: number }> {
  const byProject = new Map<string, string[]>();
  for (const k of new Set(keys.map((x) => x.trim().toUpperCase()))) {
    const project = KEY.exec(k)?.[1];
    if (project) byProject.set(project, [...(byProject.get(project) ?? []), k]);
  }
  if (!byProject.size) return { mirrors: 0, tickets: 0 };
  const mirrors = await ctx.db.query<{ workspace_id: string; source_id: string; project: string }>(
    'select workspace_id, source_id, project from workspace_mirrors where org_id = $1 and live and source_id is not null and lower(rtrim(site, \'/\')) = $2 and upper(project) = any($3::text[])',
    [orgId, siteOf(site), [...byProject.keys()]],
  );
  let tickets = 0;
  for (const m of mirrors) {
    const named = byProject.get(m.project.toUpperCase()) ?? [];
    await ctx.db.query(
      'insert into mirror_heard (workspace_id, key) select $1, unnest($2::text[]) on conflict (workspace_id, key) do update set heard_at = now(), read_at = null',
      [m.workspace_id, named],
    );
    tickets += named.length;
    const s = await sourceById(ctx.db, m.source_id);
    const refused = s ? await runRefusal(s, ctx) : 'its connector is gone';
    if (s && refused === undefined) await queueConnectorRun(ctx, s, { trigger: 'event', who: 'event' });
    else ctx.log.info('mirror.heard.waits', { workspaceId: m.workspace_id, reason: refused });
  }
  ctx.log.info('mirror.heard', { orgId, mirrors: mirrors.length, tickets });
  return { mirrors: mirrors.length, tickets };
}

/** What a run of a mirror's connector is asked to read: the tickets events named that no run read yet, and whether the net is due. */
export interface HeardRead {
  readonly keys: readonly string[];
  /** True when the run reads every ticket changed since the last net, as the timed read always did. */
  readonly net: boolean;
}

/** Whether the mirror heard its tracker lately, so it reads on events and its timed read is the net. */
const hears = async (db: Db, workspaceId: string): Promise<boolean> =>
  (await maybe<{ n: number }>(db, `select 1 as n from mirror_heard where workspace_id = $1 and heard_at > now() - make_interval(hours => ${HEARS_HOURS}) limit 1`, [workspaceId])) !== undefined;

const netDue = (netAt: Date | null, now: number): boolean => netAt === null || now - netAt.getTime() >= NET_MINUTES * 60_000;

/** Whether a scheduled run of this connector may rest: it writes a mirror that reads on events, and the net is not due. */
export async function restsOnEvents(db: Db, sourceId: string, now = Date.now()): Promise<boolean> {
  const m = await maybe<{ workspace_id: string; net_at: Date | null }>(db, 'select workspace_id, net_at from workspace_mirrors where source_id = $1 and live', [sourceId]);
  return m !== undefined && !netDue(m.net_at, now) && (await hears(db, m.workspace_id));
}

/** The read a run of the source's connector makes now; undefined when it writes no live mirror. A net served is the net done, so the next waits NET_MINUTES. */
export async function heardRead(db: Db, sourceId: string, now = Date.now()): Promise<HeardRead | undefined> {
  const m = await maybe<{ workspace_id: string; net_at: Date | null }>(db, 'select workspace_id, net_at from workspace_mirrors where source_id = $1 and live', [sourceId]);
  if (!m) return undefined;
  await db.query(`delete from mirror_heard where workspace_id = $1 and heard_at < now() - make_interval(days => ${KEPT_DAYS})`, [m.workspace_id]);
  const keys = (await db.query<{ key: string }>(`select key from mirror_heard where workspace_id = $1 and read_at is null and heard_at > now() - make_interval(hours => ${HEARS_HOURS}) order by heard_at limit ${READ_AT_ONCE}`, [m.workspace_id])).map((r) => r.key);
  const net = netDue(m.net_at, now) || !(await hears(db, m.workspace_id));
  if (net) await db.query('update workspace_mirrors set net_at = $2 where workspace_id = $1', [m.workspace_id, new Date(now)]);
  return { keys, net };
}

/** Marks read each heard ticket a run that began at `observed` wrote; an event heard after that run began still waits. */
export async function readHeard(db: Db, workspaceId: string, keys: readonly string[], observed: string): Promise<void> {
  if (keys.length) await db.query('update mirror_heard set read_at = now() where workspace_id = $1 and key = any($2::text[]) and read_at is null and heard_at <= $3', [workspaceId, keys, observed]);
}

/**
 * The changes a run wrote that no event named: tickets the mirror wrote as
 * changed, changed in the tracker after the mirror began to hear, with no
 * event heard since. Empty for a mirror that never heard an event.
 */
export async function missedChanges(db: Db, workspaceId: string, changed: readonly Ticket[]): Promise<string[]> {
  const dated = changed.filter((t) => t.updated !== undefined);
  if (!dated.length) return [];
  const heard = await db.query<{ key: string; heard_at: Date }>('select key, heard_at from mirror_heard where workspace_id = $1', [workspaceId]);
  if (!heard.length) return [];
  const since = Math.min(...heard.map((h) => h.heard_at.getTime()));
  const last = new Map(heard.map((h) => [h.key, h.heard_at.getTime()]));
  const skew = SKEW_MINUTES * 60_000;
  return dated.filter((t) => {
    const at = Date.parse(t.updated!);
    return at > since && !((last.get(t.key) ?? -Infinity) >= at - skew);
  }).map((t) => t.key);
}
