/**
 * The morning a plan starts by itself (VAN-3211, plan-auto.ts). From
 * `MORNING` on its day the hub has the plan read again, as the person whose
 * word it starts on. What the read says decides what happens next:
 *
 * - nothing has to change: the plan starts;
 * - something has to change: the plan starts, and each item the changes
 *   touch waits for its person's answer to them (`reviewed`, which the
 *   check of started work holds by);
 * - the read could not be done: nothing starts, and its person is asked.
 *
 * Each pass reads where every such plan stands from the plan, its read, and
 * the open changes, and takes the one next step, so a pass cut short is
 * taken up by the next and nothing is done twice.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { clockIn, dayStartOf, timeZone } from '../day.ts';
import { HttpError } from '../http.ts';
import { personPrincipal } from '../models/desk.ts';
import { itemTransaction, lockItems } from '../tracking/feed.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { uncheckedQuestion } from '../tracking/hub-questions.ts';
import { kindById } from '../tracking/kinds.ts';
import { locksOf } from '../tracking/lock.ts';
import { isUncheckedAsk, selfStartDay, type SelfStart } from '../tracking/plan-auto.ts';
import { openRefresh } from '../tracking/plan-refresh.ts';
import { startByItself } from '../tracking/plan-run.ts';
import { hubAsksOf } from '../tracking/questions.ts';
import type { ItemState } from '../tracking/state.ts';
import { stateById } from '../tracking/store.ts';
import { readForItsDay, readingsOf } from './plan-refresh.ts';

/** When on its day a plan is read, by the hub's clock: early, so what still holds is under way as its person sits down. */
export const MORNING = '06:00';
/** How long a read may go with its host not heard from before it counts as one that could not be done. */
const LOST_MS = 30 * 60_000;

/** SQL: the item row aliased `i` is a plan that starts by itself and has not, and its day is `$1` or before. */
const DUE = "i.auto is not null and not (i.auto ? 'ran') and not (i.auto ? 'from') and i.class = 'not-started' and i.discarded is null and i.labels ->> 'start' <= $1";

/** The organizations with a plan whose day is here, for the schedule's net; its one parameter is `morningDay`. */
export const MORNING_ORGS = `select distinct i.org_id, 'morning' from item_rows i where ${DUE}`;

/** The day whose plans may start now: today once the morning is here, and before that a day no plan is on or before. */
export function morningDay(at: Date): string {
  const { day, clock } = clockIn(timeZone(), at);
  return clock < MORNING ? '' : day;
}

/** Takes the next step of every plan of the organization whose day is here. */
export async function planMornings(ctx: AppContext, orgId: string, at = new Date()): Promise<number> {
  const day = morningDay(at);
  if (!day) return 0;
  const rows = await ctx.db.query<{ id: string; n: number }>(
    `select i.id, w.n from item_rows i cross join lateral (select count(*)::int as n from items x where x.plan_id = i.id and x.class not in ('done', 'parked')) w
      where i.org_id = $2 and ${DUE} and w.n > 0 order by i.labels ->> 'start', i.key`,
    [day, orgId],
  );
  for (const r of rows) {
    const plan = await stateById(ctx.db, r.id);
    if (!plan?.auto || plan.questions.some(isUncheckedAsk)) continue;
    try {
      await morning(ctx, { ...plan, auto: plan.auto }, r.n, at);
    } catch (err) {
      ctx.log.warn('plan.morning.failed', { plan: plan.key, error: err as Error });
    }
  }
  return rows.length;
}

/** The one next step of a plan whose day is here. */
async function morning(ctx: AppContext, plan: ItemState & { readonly auto: SelfStart }, n: number, at: Date): Promise<void> {
  const day = selfStartDay(plan);
  if (!day) return;
  const day0 = dayStartOf(day);
  const since = plan.auto.since && new Date(plan.auto.since) > day0 ? new Date(plan.auto.since) : day0;
  const checked = plan.labels['checked'];
  const go = async (note: string): Promise<void> => {
    if (await startByItself(ctx, plan.orgId, plan.id, note)) ctx.log.info('plan.morning.started', { plan: plan.key, items: n });
  };
  if (typeof checked === 'string' && checked >= day) return go(n === 1 ? 'Its 1 item was checked and still holds.' : n === 2 ? 'Both items were checked and still hold.' : `All ${n} items were checked and still hold.`);
  const [reading, changes] = await Promise.all([readingsOf(ctx.db, plan.orgId, [plan.id]).then((m) => m.get(plan.id)), openRefresh(ctx.db, plan.orgId, plan.key)]);
  const lost = reading?.state === 'working' && at.getTime() - reading.since.getTime() > LOST_MS && !(await locksOf(ctx.db, plan.orgId, [plan.id])).has(plan.id);
  if (reading?.state === 'working' && !lost) return;
  if (changes && changes.at >= since) return go('It started by itself: the work its check would change waits for an answer, and the rest started.');
  if (reading && reading.since >= since) {
    // A read that asks its person something goes on once they answer it, where it asked.
    if (reading.state !== 'waiting') await askUnchecked(ctx, plan, n, lost ? 'nothing could run it. The computer it runs on was off or out of reach.' : 'the agent stopped before it was done.');
    return;
  }
  const p = await personPrincipal(ctx.db, plan.auto.by);
  // Nobody to start it for: it stays in Plans, where whoever owns it finds it.
  if (!p) return ctx.log.warn('plan.morning.nobody', { plan: plan.key });
  try {
    await readForItsDay(ctx, p, plan, plan.auto.says);
    ctx.log.info('plan.morning.read', { plan: plan.key, items: n });
  } catch (err) {
    if (!(err instanceof HttpError) || err.status >= 500) throw err;
    await askUnchecked(ctx, plan, n, `${err.message.replace(/\.$/, '')}.`);
  }
}

/** Asks the person on whose word the plan starts whether it may start with no check; once, while that is open. */
async function askUnchecked(ctx: AppContext, plan: ItemState & { readonly auto: SelfStart }, n: number, why: string): Promise<void> {
  await itemTransaction(ctx.db, async (tx) => {
    await lockItems(tx, [plan.id]);
    const s = await stateById(tx, plan.id, true);
    const kind = s && (await kindById(tx, s.kindId));
    if (!s || !kind || !selfStartDay(s) || s.questions.some(isUncheckedAsk)) return;
    const members = await membersOf(tx, s.orgId, kind.definition);
    await hubAsksOf(tx, s.orgId, s, [{ kind: 'user', id: plan.auto.by }], uncheckedQuestion(s.title, n, why), (x) => namedBy(kind.definition, x, members));
  });
  ctx.log.info('plan.morning.unchecked', { plan: plan.key, why });
}
