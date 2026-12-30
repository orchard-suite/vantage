/** A version on trial beside the one everyone has, over the same days: how many answers each gave, how many finished, how soon they began, and what they cost. */
import type { Db } from '../../db/db.ts';
import type { Trial } from './trials.ts';

export interface Side {
  readonly answers: number;
  readonly dead: number;
  readonly calls: number;
  readonly errors: number;
  /** The typical time to the first word, in ms; none with no answer that began. */
  readonly firstMs: number | null;
  /** What an answer cost, in dollars, of those the hub paid for. */
  readonly usd: number | null;
}
const NONE: Side = { answers: 0, dead: 0, calls: 0, errors: 0, firstMs: null, usd: null };

export async function sidesOf(db: Db, orgId: string, t: Pick<Trial, 'id' | 'startedAt' | 'endedAt'>): Promise<{ readonly was: Side; readonly new: Side }> {
  const rows = await db.query<Side & { tried: boolean }>(
    `select coalesce(ran_on->'trials' ? $2, false) as tried, count(*)::int as answers, count(*) filter (where outcome = 'failed')::int as dead, coalesce(sum(tools), 0)::int as calls, coalesce(sum(tool_errors), 0)::int as errors,
            percentile_cont(0.5) within group (order by first_ms) as "firstMs", (avg(cost_usd) filter (where place = 'shared'))::float8 as usd
       from sprout_turns where org_id = $1 and created_at >= $3 and created_at < coalesce($4, now()) group by 1`,
    [orgId, t.id, t.startedAt, t.endedAt],
  );
  return { was: rows.find((r) => !r.tried) ?? NONE, new: rows.find((r) => r.tried) ?? NONE };
}

/** How often a side goes wrong: an answer that died, or a call that failed, of all it did. */
const wrong = (s: Side): number => (s.answers ? s.dead / s.answers : 0) + (s.calls ? s.errors / s.calls : 0);
/** Fewest answers before a trial can be called bad, so its first mistake never ends it, and the least it must go wrong to be. */
const ENOUGH = 20;
const TOO_WRONG = 0.04;

/** Whether what is new fails twice as often as what it would take the place of. */
export const failsTwice = (s: { readonly was: Side; readonly new: Side }): boolean => s.new.answers >= ENOUGH && wrong(s.new) >= TOO_WRONG && wrong(s.new) >= 2 * wrong(s.was);
/** Whether what is new did at least about as well. */
export const didWell = (s: { readonly was: Side; readonly new: Side }): boolean => wrong(s.new) <= wrong(s.was) * 1.1 + 0.005;
