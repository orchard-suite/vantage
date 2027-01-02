/**
 * What the Control room reads of the hub's health and acts (hub-facts.ts):
 * how the hub answers now, what agents did today (from the items' event
 * log, by what each credential proves: VAN-3102), and which audit acts are
 * an admin's.
 */
import type { Db } from '../db/db.ts';
import { dayOf, timeZone } from '../day.ts';
import { tallies } from '../models/event-tallies.ts';

/**
 * How the hub answers now, as this process can measure it: a database
 * round trip, the jobs due that no worker took yet, how far behind the
 * search index is, and the process's memory and uptime. The request times
 * the hub records (metrics.ts) go to the telemetry collector and are not
 * kept in the process, so the Control room cannot read them.
 */
export interface Health {
  readonly dbMs: number | null;
  readonly jobsDue: number | null;
  /** Seconds since the oldest change the search index has not taken; null when the hub keeps no index feed. */
  readonly indexLag: number | null;
  readonly rssBytes: number;
  readonly upSeconds: number;
}

export async function health(db: Db): Promise<Health> {
  const t0 = performance.now();
  const ping = await db.query('select 1 as ok').then(() => Math.round(performance.now() - t0)).catch(() => null);
  const [jobs, lag] = await Promise.all([
    db.query<{ n: number }>("select count(*)::int as n from jobs where state = 'queued' and run_at <= now()").then((r) => r[0]?.n ?? 0).catch(() => null),
    db.query<{ s: number | null }>('select extract(epoch from now() - min(created_at))::float8 as s from index_feed').then((r) => Math.max(0, Math.round(Number(r[0]?.s ?? 0)))).catch(() => null),
  ]);
  return { dbMs: ping, jobsDue: jobs, indexLag: lag, rssBytes: process.memoryUsage().rss, upSeconds: Math.round(process.uptime()) };
}

/** The audit acts an admin answers for: access, people, policy, limits, and workspaces coming and going. */
export const ADMIN_ACTS = ['grant.set', 'grant.remove', 'workspace.starters', 'workspace.desk', 'agent.approve', 'agent.access', 'team.create', 'team.member.add', 'team.member.remove', 'tool.give', 'tool.take', 'tool.ask', 'tool.gain', 'tool.lose', 'user.update', 'person.join', 'policy.change', 'ai.limits.set', 'ai.limits.user.set', 'ai.limits.user.clear', 'favorites.organization', 'workspace.archive', 'workspace.disable', 'workspace.restore', 'workspace.purge', 'connection.approve', 'standard.settings', 'scopes.write', 'secret.put', 'secret.delete'] as const;

/** What agents did to work items today, on the estate's own day. */
export async function agentActs(db: Db, orgId: string, now = new Date()): Promise<number> {
  const rows = await db.query<{ n: number }>(`select coalesce(sum(t.n), 0)::int as n from ${tallies('$1')} t where t.actor_kind = 'agent' and t.hour >= $2::date::timestamp at time zone $3`, [orgId, dayOf(now), timeZone()]);
  return rows[0]!.n;
}
