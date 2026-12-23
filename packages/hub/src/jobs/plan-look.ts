/**
 * The planner's looks (VAN-3211). A space job on `{on: 'plan'}` reads a
 * plan in its space twice over: once for each set of work a draft holds,
 * for the waits a reader of its design would see, and once for each
 * standstill of a running plan, for what holds it. Neither is on a clock:
 * work that joins a draft queues the first, and the order check queues
 * the second when it finds open work, none of it free, at work, or
 * waiting on its person. A look it fired keeps its key, so the same set
 * of work, or the same standstill, is never handed to a run twice. A
 * person's Work it out again fires one with no key, whatever was read
 * before.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { ItemState } from '../tracking/state.ts';
import { stateById } from '../tracking/store.ts';
import { isOn, liveInstalls, type Install } from './install.ts';
import { fireInstall, type Fired } from './fire.ts';
import { jobRunner } from './runner.ts';
import { planRead, type PlanLook, type PlanLookJob } from './plan-queue.ts';

/** The fewest open items a draft holds before a run reads it: one item waits on nothing in its plan. */
export const PLAN_LOOK_MIN = 2;

/** A plan's open work as a look counts it: how many items, and the newest event that put one of them in. */
async function openWork(db: Db, planId: string): Promise<{ items: number; newest: string | null }> {
  const row = await maybe<{ items: number; newest: string | null }>(
    db,
    `select count(*)::int as items, max((select max(e.position) from item_events e where e.item_id = i.id and e.type = 'planned' and not (e.data ? 'moved')))::text as newest
       from items i where i.plan_id = $1 and i.class not in ('done', 'parked')`,
    [planId],
  );
  return row ?? { items: 0, newest: null };
}

/** The installs that read this plan: each space job on plans, on, in the plan's space. */
export async function plannersOf(ctx: AppContext, plan: Pick<ItemState, 'orgId' | 'workspaceId'>): Promise<Install[]> {
  if (!jobRunner(ctx.config)) return [];
  return (await liveInstalls(ctx.db, plan.orgId)).filter((i) => i.trigger.on === 'plan' && i.workspaceId === plan.workspaceId && isOn(i));
}

/** One queued look: fires each install on plans in the plan's space, once for this set of work or this standstill. */
export async function planLook(ctx: AppContext, orgId: string, job: PlanLookJob): Promise<Fired[]> {
  const plan = await stateById(ctx.db, job.plan);
  // A draft is read for its waits, and a running plan for what stopped it; a plan that moved on since the look was queued needs neither.
  if (!plan || plan.orgId !== orgId || plan.class !== (job.look === 'waits' ? 'not-started' : 'in-progress')) return [];
  const installs = await plannersOf(ctx, plan);
  if (!installs.length) return [];
  const work = await openWork(ctx.db, plan.id);
  const version = job.look === 'waits' ? work.newest : (job.shape ?? null);
  if (work.items < (job.look === 'waits' ? PLAN_LOOK_MIN : 1) || !version) return [];
  const look: PlanLook = { plan: plan.key, look: job.look, items: work.items, read: planRead(plan.key) };
  const out: Fired[] = [];
  for (const i of installs) out.push(await fireInstall(ctx, i, null, { plan: look }, `plan:${i.id}:${plan.key}:${job.look}@${version}`));
  ctx.log.info('jobs.plan.look', { plan: plan.key, look: job.look, installs: installs.length, fired: out.filter((f) => f.run && !f.held).length, held: out.filter((f) => f.held).length });
  return out;
}

/** A person's Work it out again: each install on plans in the plan's space reads it now, whatever was read before. Answers how many runs started. */
export async function planLookNow(ctx: AppContext, plan: ItemState): Promise<number> {
  const work = await openWork(ctx.db, plan.id);
  if (work.items < PLAN_LOOK_MIN) return 0;
  const look: PlanLook = { plan: plan.key, look: 'waits', items: work.items, read: planRead(plan.key) };
  let fired = 0;
  for (const i of await plannersOf(ctx, plan)) if ((await fireInstall(ctx, i, null, { plan: look })).run) fired += 1;
  return fired;
}
