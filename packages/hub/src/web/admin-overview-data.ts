/**
 * What the admin Overview reads beyond the footprint: how many agents and
 * records the hub holds, who acted on work each day (from the items' event
 * log, by what each credential proves: VAN-3102), and the latest admin acts
 * from the audit log.
 * Days are the estate's, in TIME_ZONE.
 */
import type { Db } from '../db/db.ts';
import { timeZone } from '../day.ts';
import type { ActorKind } from '../tracking/store.ts';
import { firstAt, tallies } from '../models/event-tallies.ts';

/** How many days the acts chart spans. */
export const ACT_DAYS = 30;

export interface DayActs {
  /** YYYY-MM-DD in the estate's zone. */
  readonly day: string;
  /** A person's own sign-in. */
  readonly people: number;
  readonly agents: number;
  /** A key with no agent behind it: a script, a service, or anyone holding one. */
  readonly tokens: number;
}

/** Who acted on work in the window: by day for people, agents, and tokens; the rest as totals; and where the log starts. */
export interface Acts {
  readonly days: readonly DayActs[];
  /** Imports, connectors and modules, and the hub itself: work did not happen by these hands, so they are counted apart. */
  readonly imports: number;
  readonly apps: number;
  readonly hub: number;
  /** The first event the hub holds, when it falls inside the window: the days before it hold no log, not no work. */
  readonly since: string | null;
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
  readonly acts: Acts;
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
  'scopes.write': 'changed the tree of areas',
  'secret.put': 'set a secret',
  'secret.delete': 'removed a secret',
};

export const ADMIN_ACTS = ['grant.set', 'grant.remove', 'team.create', 'team.member.add', 'team.member.remove', 'user.update', 'policy.change', 'ai.limits.set', 'ai.limits.user.set', 'ai.limits.user.clear', 'favorites.organization', 'workspace.archive', 'workspace.disable', 'workspace.restore', 'workspace.purge', 'connection.approve', 'standard.settings', 'scopes.write', 'secret.put', 'secret.delete'] as const;

/** Every day of the window, oldest first, with the acts on work items that day by people, agents, and tokens (a quiet day counts zero); the other kinds as totals; and where the log starts. */
export async function actsByDay(db: Db, orgId: string, now = new Date()): Promise<Acts> {
  const tz = timeZone();
  const from = new Date(now.getTime() - ACT_DAYS * 86_400_000);
  const dayOf = (at: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  const [rows, first] = await Promise.all([
    db.query<{ day: string; kind: ActorKind; n: number }>(
      `select to_char((t.hour at time zone $2)::date, 'YYYY-MM-DD') as day, t.actor_kind as kind, sum(t.n)::int as n
         from ${tallies('$1')} t where t.hour >= date_trunc('hour', $3::timestamptz, 'UTC') group by 1, 2`,
      [orgId, tz, from],
    ),
    db.query<{ at: Date | null }>(`select ${firstAt('$1')} as at`, [orgId]),
  ]);
  const days: DayActs[] = [];
  for (let i = ACT_DAYS - 1; i >= 0; i--) {
    const day = dayOf(new Date(now.getTime() - i * 86_400_000));
    const of = (kind: ActorKind): number => rows.find((r) => r.day === day && r.kind === kind)?.n ?? 0;
    days.push({ day, people: of('person'), agents: of('agent'), tokens: of('token') });
  }
  const total = (kind: ActorKind): number => rows.filter((r) => r.kind === kind).reduce((s, r) => s + r.n, 0);
  const start = first[0]?.at ? new Date(first[0].at) : undefined;
  return { days, imports: total('import'), apps: total('app'), hub: total('system'), since: start && start > from ? dayOf(start) : null };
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
