/**
 * The planner's looks (VAN-3211). A space job on `{on: 'plan'}` reads a
 * plan in its space twice over: once for each set of work a draft holds,
 * for the waits a reader of its design would see, and once for each
 * standstill of a running plan, for what holds it. Neither is on a clock:
 * work that joins a draft queues the first, and the check of started work queues
 * the second when it finds open work, none of it free, at work, or
 * waiting on its person. A look it fired keeps its key, so the same set
 * of work, or the same standstill, is never handed to a run twice. A
 * person's Work it out again queues a look of its own, at once, on a
 * draft or a running plan, whatever was read before. A draft its person
 * has checked, or is having checked, since its newest work joined needs no
 * look of its own: the check sets the waits, and one agent reads it, not two.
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

/** Whether a check of the plan read, or is reading, every item it holds: one that began, or was answered, after the newest of them joined. */
async function checkedSince(db: Db, plan: Pick<ItemState, 'id' | 'orgId'>): Promise<boolean> {
  return (
    (await maybe(
      db,
      `with joined as (select max(e.at) as at from items i join item_events e on e.item_id = i.id and e.type = 'planned' and not (e.data ? 'moved') where i.plan_id = $2 and i.class not in ('done', 'parked'))
       select 1 as x from joined where exists (select 1 from sprout_conversations c where c.org_id = $1 and c.item_id = $2 and c.works = 'refresh' and c.created_at >= joined.at)
          or exists (select 1 from item_events e where e.item_id = $2 and e.type = 'changed' and e.data -> 'labels' ? 'checked' and e.at >= joined.at)`,
      [plan.orgId, plan.id],
    )) !== undefined
  );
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
  const open = plan?.class === 'not-started' || plan?.class === 'in-progress';
  if (!plan || plan.orgId !== orgId || (job.again ? !open : plan.class !== (job.look === 'waits' ? 'not-started' : 'in-progress'))) return [];
  const installs = await plannersOf(ctx, plan);
  if (!installs.length) return [];
  const work = await openWork(ctx.db, plan.id);
  const version = job.again ? `again:${job.again}` : job.look === 'waits' ? work.newest : (job.shape ?? null);
  if (work.items < (job.look === 'waits' ? PLAN_LOOK_MIN : 1) || !version) return [];
  if (job.look === 'waits' && !job.again && (await checkedSince(ctx.db, plan))) return [];
  const look: PlanLook = { plan: plan.key, look: job.look, items: work.items, read: planRead(plan.key) };
  const out: Fired[] = [];
  for (const i of installs) out.push(await fireInstall(ctx, i, null, { plan: look }, `plan:${i.id}:${plan.key}:${job.look}@${version}`));
  ctx.log.info('jobs.plan.look', { plan: plan.key, look: job.look, installs: installs.length, fired: out.filter((f) => f.run && !f.held).length, held: out.filter((f) => f.held).length });
  return out;
}
