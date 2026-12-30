/**
 * Trouble worth telling an admin (VAN-5021 point 19): a goal missed over
 * the last hour, an app that fails more than usual, people who wait for a
 * place, and spending near the organization's limit. Each opens once, is
 * told while it lasts where the settings say so, and is kept after it ends,
 * so the Service page can say what went wrong before.
 */
import type { AppContext } from '../../context.ts';
import { randomId } from '../../crypto.ts';
import type { Db } from '../../db/db.ts';
import { monthKey, monthStart } from '../../day.ts';
import { orgLimits, WARN_AT } from '../../revise/limits.ts';
import { spentSince } from '../../revise/usage.ts';
import { keepPeaks, type Now } from './peaks.ts';
import { openProblems } from './problems.ts';

/** What Sprout aims for: the share of answers that finish, the typical time to the first word, and the share of tool calls that work. */
export const GOALS = { finish: 0.98, firstMs: 5000, calls: 0.97 } as const;
export type GoalName = 'finish' | 'first' | 'calls';

export type IncidentKind = 'goal' | 'app' | 'waiting' | 'budget';
export interface Incident {
  readonly id: string;
  readonly kind: IncidentKind;
  /** The goal, the act as `app/act`, or the month. */
  readonly what: string;
  /** How many it touched, as `late:31` or `people:4`: a number the page puts into words. */
  readonly says: string;
  readonly beganAt: Date;
  readonly endedAt: Date | null;
}

const COLUMNS = 'id, kind, what, says, began_at, ended_at';
interface Row {
  readonly id: string;
  readonly kind: IncidentKind;
  readonly what: string;
  readonly says: string;
  readonly began_at: Date;
  readonly ended_at: Date | null;
}
const fromRow = (r: Row): Incident => ({ id: r.id, kind: r.kind, what: r.what, says: r.says, beganAt: new Date(r.began_at), endedAt: r.ended_at ? new Date(r.ended_at) : null });
export const openIncidents = async (db: Db, orgId: string): Promise<Incident[]> => (await db.query<Row>(`select ${COLUMNS} from sprout_incidents where org_id = $1 and ended_at is null order by began_at desc`, [orgId])).map(fromRow);
export const pastIncidents = async (db: Db, orgId: string, limit = 12): Promise<Incident[]> => (await db.query<Row>(`select ${COLUMNS} from sprout_incidents where org_id = $1 order by began_at desc limit $2`, [orgId, limit])).map(fromRow);

/** One trouble that is there now, with the number it touches. */
export interface Trouble {
  readonly kind: IncidentKind;
  readonly what: string;
  readonly says: string;
}

/** The last hour of one organization. */
interface Hour {
  readonly turns: number;
  readonly dead: number;
  readonly started: number;
  readonly first: number | null;
  readonly calls: number;
  readonly errors: number;
}

/** Fewest answers, and calls, an hour needs before a share of them means something; and how many must have gone wrong. */
const ANSWERS = 10;
const CALLS = 30;
const WRONG = 2;
/** How long someone waits for a place before it is trouble, in seconds. */
const WAIT_S = 30;

/** What is wrong by the last hour's numbers. */
export function missedGoals(h: Hour): Trouble[] {
  return [
    ...(h.turns >= ANSWERS && h.dead >= WRONG && 1 - h.dead / h.turns < GOALS.finish ? [{ kind: 'goal' as const, what: 'finish', says: String(h.dead) }] : []),
    ...(h.started >= ANSWERS && h.first !== null && h.first > GOALS.firstMs ? [{ kind: 'goal' as const, what: 'first', says: String(Math.round(h.first)) }] : []),
    ...(h.calls >= CALLS && h.errors >= WRONG && 1 - h.errors / h.calls < GOALS.calls ? [{ kind: 'goal' as const, what: 'calls', says: String(h.errors) }] : []),
  ];
}

async function troubles(ctx: AppContext, orgId: string, now: Now | undefined): Promise<Trouble[]> {
  const [hour, problems, limits] = await Promise.all([
    ctx.db.query<Hour>(
      `select count(*)::int as turns, count(*) filter (where outcome = 'failed')::int as dead, count(first_ms)::int as started, percentile_cont(0.5) within group (order by first_ms) as first,
              coalesce(sum(tools), 0)::int as calls, coalesce(sum(tool_errors), 0)::int as errors
         from sprout_turns where org_id = $1 and created_at > now() - interval '1 hour'`,
      [orgId],
    ),
    openProblems(ctx.db, orgId),
    orgLimits(ctx.db, ctx.config, orgId),
  ]);
  const spent = limits.orgMonthlyUsd ? await spentSince(ctx.db, orgId, undefined, monthStart(new Date())) : 0;
  return [
    ...(hour[0] ? missedGoals(hour[0]) : []),
    ...problems.map((p) => ({ kind: 'app' as const, what: `${p.app}/${p.kind}`, says: p.id })),
    ...(now && now.waiting && now.longest > WAIT_S ? [{ kind: 'waiting' as const, what: 'place', says: String(now.waiting) }] : []),
    ...(limits.orgMonthlyUsd && spent >= WARN_AT * limits.orgMonthlyUsd ? [{ kind: 'budget' as const, what: monthKey(new Date()), says: String(Math.round((spent / limits.orgMonthlyUsd) * 100)) }] : []),
  ];
}

/** Opens what is new, keeps the worst number of what lasts, and ends what is over. */
export async function keepIncidents(ctx: AppContext): Promise<void> {
  const now = await keepPeaks(ctx);
  const orgs = await ctx.db.query<{ id: string }>("select distinct org_id as id from sprout_turns where created_at > now() - interval '1 day' union select org_id from sprout_incidents where ended_at is null union select org_id from sprout_problems where state <> 'closed'");
  for (const { id } of orgs) {
    const is = await troubles(ctx, id, now.get(id));
    const was = await openIncidents(ctx.db, id);
    const same = (a: { readonly kind: string; readonly what: string }, b: { readonly kind: string; readonly what: string }): boolean => a.kind === b.kind && a.what === b.what;
    for (const t of is) {
      const on = was.find((w) => same(w, t));
      if (!on) {
        const made = await ctx.db.query('insert into sprout_incidents (id, org_id, kind, what, says) values ($1, $2, $3, $4, $5) on conflict do nothing returning id', [`inc_${randomId()}`, id, t.kind, t.what, t.says]);
        if (made.length) ctx.log.info('sprout.incident.opened', { orgId: id, kind: t.kind, what: t.what });
      } else if (t.kind !== 'app' && Number(t.says) > Number(on.says)) await ctx.db.query('update sprout_incidents set says = $2 where id = $1', [on.id, t.says]);
    }
    const over = was.filter((w) => !is.some((t) => same(w, t))).map((w) => w.id);
    if (over.length) await ctx.db.query('update sprout_incidents set ended_at = now() where id = any($1::text[])', [over]);
  }
}
