/**
 * A run's working time and cost, asked of the estate's meter when the run
 * finishes on the hub (VAN-3124). The meter is Tally: TALLY_URL, with a
 * TALLY_TOKEN its RUN_TOKENS lets price any machine's run. It answers the
 * minutes the run used tokens in from a time, so a test suite, a deploy,
 * or a person awaited is not work, and the whole run's cost.
 *
 * The hub asks from when the run's work on the item began, which only the
 * hub knows: claims come from the session, from commits, and from orders,
 * and an agent often claims as it finishes. So the sitting is the run's
 * time since it last finished anything, or since it started, and from the
 * time its claim says the work began when that is later. Work filed after
 * it was done says when it ended too, and then only the minutes between
 * the two count: what the run worked since the one, less what it worked
 * since the other. A meter that is
 * off, slow, or answers nonsense leaves the record as the run sent it and
 * never holds the finish.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Filed } from './began.ts';
import type { RunRecord } from './state.ts';

/** How long a finish waits for the meter. */
const METER_TIMEOUT_MS = 3000;

const Answer = z.object({
  amount: z.number().nonnegative(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  tokens: z.number().int().nonnegative(),
  busy_seconds: z.number().int().nonnegative(),
});

/** What the meter says of a run: its whole cost, and the seconds it worked since a time. */
export interface Metered {
  readonly cost: NonNullable<RunRecord['cost']>;
  readonly seconds: number;
}

/** When run `run`'s work on `itemId` began, as the hub's record says, or none when the run left no trace before. */
export async function sittingSince(db: Pick<Db, 'query'>, orgId: string, run: string, itemId: string): Promise<Date | undefined> {
  const rows = await db.query<{ since: Date | string | null }>(
    `select greatest(
        (select greatest(r.finished_at, r.started_at) from runs r where r.org_id = $1 and r.id = $2),
        (select max((c.data ->> 'began')::timestamptz) from item_events c
          where c.item_id = $3 and c.run = $2 and c.type = 'claimed' and c.data ? 'began'
            and c.position > coalesce((select max(q.position) from item_events q where q.item_id = $3 and q.type = 'ran'), 0))
      ) as since`,
    [orgId, run, itemId],
  );
  const since = rows[0]?.since;
  return since ? new Date(since) : undefined;
}

/** What the meter says run `run` cost, and how long it worked since `since`; undefined when the hub has no meter or it gave no answer. */
export async function meterRun(ctx: AppContext, run: string, since: Date | undefined): Promise<Metered | undefined> {
  const { TALLY_URL: base, TALLY_TOKEN: token } = ctx.config;
  if (!base || !token) return undefined;
  const q = since ? `?since=${encodeURIComponent(since.toISOString().replace(/\.\d{3}Z$/, 'Z'))}` : '';
  try {
    const res = await ctx.fetch(`${base}/v1/runs/${encodeURIComponent(run)}${q}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(METER_TIMEOUT_MS) });
    if (!res.ok) {
      // A run no machine posted is a run the estate does not meter, such as a person's own call.
      if (res.status !== 404) ctx.log.warn('run.meter.failed', { run, status: res.status });
      return undefined;
    }
    const a = Answer.parse(await res.json());
    return { cost: { amount: a.amount, currency: a.currency, tokens: a.tokens }, seconds: a.busy_seconds };
  } catch (err) {
    ctx.log.warn('run.meter.failed', { run, error: err instanceof z.ZodError ? 'an answer in a shape the hub does not read' : err instanceof Error ? err.message : String(err) });
    return undefined;
  }
}

/** What the meter says of work that was over before it was filed: the run's cost, and the seconds it worked from when the work began to when it ended. */
export async function meterFiled(ctx: AppContext, run: string, filed: Filed): Promise<Metered | undefined> {
  const [from, after] = await Promise.all([meterRun(ctx, run, filed.began), meterRun(ctx, run, filed.ended)]);
  // Without both answers the time between is not known, and no seconds reads as that.
  return from && { ...from, seconds: after ? Math.max(0, from.seconds - after.seconds) : 0 };
}

/**
 * The run record with what the meter says: its seconds in place of what the
 * run sent, since the meter counts the minutes it worked and a runtime only
 * guesses, and its cost where it sent none. A minute the meter has not seen
 * yet reads as the meter not knowing, never as a run that took no time.
 */
export function metered(r: RunRecord, m: Metered | undefined): RunRecord {
  if (!m) return r;
  return { ...r, ...(m.seconds > 0 ? { seconds: m.seconds } : {}), ...(r.cost ? {} : { cost: m.cost }) };
}
