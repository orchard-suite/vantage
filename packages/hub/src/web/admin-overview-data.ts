/**
 * What the admin Overview reads beyond the footprint: how many agents and
 * records the hub holds, who acted on work each day (people or agents, from
 * the items' event log), and the latest admin acts from the audit log.
 * Days are the estate's, in TIME_ZONE.
 */
import type { Db } from '../db/db.ts';
import { timeZone } from '../day.ts';

/** How many days the acts chart spans. */
export const ACT_DAYS = 30;

export interface DayActs {
  /** YYYY-MM-DD in the estate's zone. */
  readonly day: string;
  readonly people: number;
  readonly agents: number;
}

export interface AdminAct {
  /** The person who acted, by address (or their id when they have none). */
  readonly who: string;
  readonly what: string;
  /** What it touched, by name: a workspace or a person; the raw target when it names neither. */
  readonly target: string;
  readonly at: Date;
}

/**
 * How the hub answers now, as this process can measure it: a database
 * round trip, the jobs due that no worker took yet, how far behind the
 * search index is, and the process's memory and uptime. The request times
 * the hub records (metrics.ts) go to the telemetry collector and are not
 * kept in the process, so the Overview cannot read them.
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

export interface OverviewFacts {
  readonly health: Health;
  readonly agents: number;
  readonly records: number;
  readonly acts: readonly DayActs[];
  readonly recent: readonly AdminAct[];
}

/** The audit acts an admin answers for: access, people, policy, limits, and workspaces coming and going. */
/** What each admin act reads as in a sentence. */
export const ADMIN_ACT_WORDS: Readonly<Record<(typeof ADMIN_ACTS)[number], string>> = {
  'grant.set': 'changed who can open',
  'grant.remove': 'took away access to',
  'team.create': 'made the team',
  'team.member.add': 'added someone to',
  'team.member.remove': 'took someone out of',
  'user.update': 'changed the rights of',
  'policy.change': 'changed the ruling policy of',
  'ai.limits.set': 'set the model limits',
  'ai.limits.user.set': 'set the model limits of',
  'ai.limits.user.clear': 'put back the default limits of',
  'favorites.organization': 'changed the pinned spaces',
  'workspace.archive': 'archived',
  'workspace.disable': 'deleted',
  'workspace.restore': 'restored',
  'workspace.purge': 'purged',
  'connection.approve': 'approved',
  'standard.settings': 'changed the standard settings',
  'scopes.write': 'changed the scope tree',
  'secret.put': 'set a secret',
  'secret.delete': 'removed a secret',
};

export const ADMIN_ACTS = ['grant.set', 'grant.remove', 'team.create', 'team.member.add', 'team.member.remove', 'user.update', 'policy.change', 'ai.limits.set', 'ai.limits.user.set', 'ai.limits.user.clear', 'favorites.organization', 'workspace.archive', 'workspace.disable', 'workspace.restore', 'workspace.purge', 'connection.approve', 'standard.settings', 'scopes.write', 'secret.put', 'secret.delete'] as const;

/** Every day of the window, oldest first, with the acts on work items that day by people and by agents; a quiet day counts zero. */
export async function actsByDay(db: Db, orgId: string, now = new Date()): Promise<DayActs[]> {
  const tz = timeZone();
  const rows = await db.query<{ day: string; kind: string; n: number }>(
    `select to_char((at at time zone $2)::date, 'YYYY-MM-DD') as day, actor_kind as kind, count(*)::int as n
       from item_events where org_id = $1 and at >= $3 and actor_kind in ('person', 'agent') group by 1, 2`,
    [orgId, tz, new Date(now.getTime() - ACT_DAYS * 86_400_000)],
  );
  const days: DayActs[] = [];
  for (let i = ACT_DAYS - 1; i >= 0; i--) {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now.getTime() - i * 86_400_000));
    const of = (kind: string): number => rows.find((r) => r.day === day && r.kind === kind)?.n ?? 0;
    days.push({ day, people: of('person'), agents: of('agent') });
  }
  return days;
}

export async function overviewFacts(db: Db, orgId: string, now = new Date()): Promise<OverviewFacts> {
  const [h, agents, records, acts, recent] = await Promise.all([
    health(db),
    db.query<{ n: number }>('select count(*)::int as n from agents where org_id = $1 and revoked_at is null', [orgId]),
    db.query<{ n: number }>('select count(*)::int as n from decisions where org_id = $1', [orgId]),
    actsByDay(db, orgId, now),
    db.query<AdminAct>('select who, what, target, at from audit where org_id = $1 and what = any($2::text[]) order by at desc limit 6', [orgId, [...ADMIN_ACTS]]),
  ]);
  // The audit keeps ids (`<user> via token <id>`, `workspace:<id>`); a person reads names.
  const userIds = recent.map((r) => r.who.split(' ')[0]!);
  const targets = recent.map((r) => /^(workspace|user):(.+)$/.exec(r.target)).filter((m): m is RegExpExecArray => !!m);
  const [users, spaces] = await Promise.all([
    db.query<{ id: string; label: string }>('select id, coalesce(lower(email), display_name, subject) as label from users where id = any($1::text[])', [[...userIds, ...targets.filter((m) => m[1] === 'user').map((m) => m[2]!)]]),
    db.query<{ id: string; name: string }>('select id, name from workspaces where id = any($1::text[])', [targets.filter((m) => m[1] === 'workspace').map((m) => m[2]!)]),
  ]);
  const user = new Map(users.map((u) => [u.id, u.label]));
  const space = new Map(spaces.map((w) => [w.id, w.name]));
  const named = (t: string): string => {
    const m = /^(workspace|user):(.+)$/.exec(t);
    return (m && (m[1] === 'workspace' ? space.get(m[2]!) : user.get(m[2]!))) ?? t;
  };
  return { health: h, agents: agents[0]?.n ?? 0, records: records[0]?.n ?? 0, acts, recent: recent.map((r) => ({ ...r, who: user.get(r.who.split(' ')[0]!) ?? r.who, target: named(r.target) })) };
}
