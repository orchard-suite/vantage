/**
 * Orchestrate's Plan look (VAN-3211): it opens on the plan that runs. One
 * strip says the plan, its day, how much shipped and builds, and whether it
 * fits; one line names each builder at work and the two hard limits; then
 * the plan's work in its order, each row with its stage, who has it now,
 * and the one act that moves it: Pause what builds, Start what waits, Done
 * on the reader's own work. Start opens the start answer (tracking/start.ts).
 */
import { minutesText } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem, reachOf, visibleWhere } from '../tracking/access.ts';
import { standings } from '../tracking/budget.ts';
import { buildersAtWork, buildersStanding } from '../tracking/fuse.ts';
import { membersOf, openMoves } from '../tracking/gate.ts';
import { people } from '../tracking/item-turn.ts';
import { listOf } from '../tracking/order-lists.ts';
import { NOT_BUILDERS } from '../tracking/order-items.ts';
import { OPEN_ORDER } from '../tracking/order-measures.ts';
import { fitOf, hoursText, needsOf, workdays } from '../tracking/plan-fit.ts';
import { spendOf } from '../tracking/start.ts';
import { OPEN_WAIT, WAIT_LINKS, WAIT_NAME } from '../tracking/sql-rules.ts';
import { stateById } from '../tracking/store.ts';
import { timeSetting } from '../time/settings.ts';
import { calendarDay, dayOf } from '../day.ts';
import { datesText, fitItem, label, rowsOf, type ItemRow, type PlanRow } from './plan-page.ts';
import { itemUrl } from './work-views.ts';

/** Where a row of the running plan stands. */
export type RunStage = 'shipped' | 'building' | 'asks' | 'paused' | 'planned' | 'todo';

export interface PlanRunRow extends PlanRow {
  readonly rank: number;
  readonly stage: RunStage;
  /** Who has it now, or what it waits for, in a few words. */
  readonly who: string;
  /** The one act the row offers the reader. */
  readonly act?: 'pause' | 'start' | 'done';
  /** With done: the state the reader's move takes it to. */
  readonly to?: string;
  /** The first in line: its Start is the page's main act. */
  readonly next?: true;
}

export interface PlanRunView {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  /** The order that carries it, by key: Orders in motion leaves it out. */
  readonly order?: string;
  /** Its day, its dates, and its owner. */
  readonly meta: readonly string[];
  readonly shipped: number;
  readonly building: number;
  readonly total: number;
  readonly fit: { readonly tone: 'ok' | 'over' | 'none'; readonly text: string };
  readonly slots: readonly { readonly label: string; readonly key: string; readonly url: string }[];
  /** The two hard limits in one line: "2 of 2 at once · $412 of $1,500 this month". */
  readonly limits: string;
  readonly rows: readonly PlanRunRow[];
  /** The other plans that run here, to switch to. */
  readonly others: readonly { readonly key: string; readonly title: string; readonly href: string }[];
}

/** Which running plans an Orchestrate reads: a person's own, every one they see, or a space's. */
export type RunOf = { readonly person: 'mine' | 'all' } | { readonly workspace: string };

interface RunRow extends ItemRow {
  readonly id: string;
  readonly since: string;
  readonly asked: boolean;
  readonly claimed: string | null;
}

/** The running plans an Orchestrate reads, newest start first. */
async function runningPlans(ctx: AppContext, p: Principal, of: RunOf): Promise<{ id: string; key: string; title: string; workspace: string }[]> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const where = 'workspace' in of ? 'i.workspace_id = $2' : of.person === 'mine' ? "i.owner_kind = 'user' and i.owner_id = $2" : '$2::text is not null';
  return ctx.dbRead.query(
    `select i.id, i.key, i.title, w.slug as workspace from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and k.root = 'plan' and i.class = 'in-progress' and ${where} and ${vis.sql}
      order by coalesce(i.labels ->> 'start', '') desc, i.key limit 12`,
    [p.orgId, 'workspace' in of ? of.workspace : p.userId, ...vis.params],
  );
}

/** The Plan look's model: the running plan asked for, else the newest; none when nothing runs here. */
export async function planRunOf(ctx: AppContext, p: Principal, of: RunOf, asked: string | undefined, today: string = dayOf()): Promise<PlanRunView | undefined> {
  const plans = await runningPlans(ctx, p, of);
  const pick = plans.find((x) => x.key === asked) ?? plans[0];
  if (!pick) return undefined;
  const plan = (await stateById(ctx.dbRead, pick.id))!;
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<RunRow>(
    `select i.id, i.key, i.title, w.slug as workspace, i.kind_id, k.root, i.class, i.labels, case when i.owner_kind = 'user' then i.owner_id end as owner_user,
            i.state_since::text as since, jsonb_array_length(i.questions) > 0 as asked,
            (select max(e.at)::text from item_events e where e.type = 'claimed' and (e.item_id = i.id or e.item_id in (select pl.item_id from item_links pl where pl.rel = 'part-of' and pl.target = i.id))) as claimed
       from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.plan_id = $2 and ${vis.sql} order by i.plan_rank collate "C", i.key limit 300`,
    [p.orgId, plan.id, ...vis.params],
  );
  const needs = await needsOf(ctx, p, rows.map(fitItem));
  const shown = await rowsOf(ctx, p, rows, needs);
  const order = await ctx.dbRead.query<{ key: string; labels: Record<string, string> }>(
    `select o.key, o.labels from items o join item_kinds k on k.id = o.kind_id join item_links l on l.item_id = o.id where l.target = $1 and l.rel = 'waits-on' and ${OPEN_ORDER} order by o.created_at desc limit 1`,
    [plan.id],
  );
  const paused = order[0] ? listOf(order[0].labels, 'paused') : new Set<string>();
  const past = order[0] ? listOf(order[0].labels, 'past') : new Set<string>();
  const waits = await ctx.dbRead.query<{ item: string; name: string }>(`select l.item_id as item, ${WAIT_NAME} as name from ${WAIT_LINKS} l where l.item_id = any($1::text[]) and ${OPEN_WAIT} order by name`, [rows.map((r) => r.id)]);
  const atWork = new Set((await buildersAtWork(ctx.dbRead, p.orgId)).map((w) => w.key));
  const builders = await buildersStanding(ctx.dbRead, p.orgId, plan.scope);
  const spend = spendOf(await standings(ctx.dbRead, p.orgId, [{ person: p.userId }, { house: true }]));
  const full = (builders.of !== undefined && builders.at >= builders.of) || spend?.reached === true;
  const names = await people(ctx, rows.map((r) => r.owner_user));
  const now = Date.now();
  let builder = 0;
  let next = true;
  const out: PlanRunRow[] = [];
  for (const [i, r] of rows.entries()) {
    const base = { ...shown[i]!, rank: i + 1 };
    const own = (NOT_BUILDERS as readonly string[]).includes(r.root ?? '');
    const wait = waits.find((w) => w.item === r.id && !past.has(r.key));
    if (r.class === 'done' || r.class === 'parked') {
      out.push({ ...base, stage: 'shipped', who: r.class === 'done' ? `Shipped ${calendarDay(dayOf(r.since), today)}` : 'Dropped' });
    } else if (r.asked) {
      out.push({ ...base, stage: 'asks', who: 'A question waits on its page' });
    } else if (own) {
      const name = r.owner_user ? (names.get(r.owner_user) ?? 'Someone') : undefined;
      const mine = r.owner_user === p.userId;
      const to = mine ? await doneMove(ctx, p, r.key) : undefined;
      out.push({ ...base, stage: 'todo', who: mine ? `Yours: ${name!}` : name ? `${name}'s` : 'Nobody has it', ...(to ? { act: 'done' as const, to } : {}) });
    } else if (atWork.has(r.key)) {
      builder++;
      const since = r.claimed ? Math.max(1, (now - Date.parse(r.claimed)) / 60_000) : undefined;
      out.push({ ...base, stage: 'building', who: `Builder ${builder}${since ? ` · on it ${minutesText(since)}` : ''}`, act: 'pause' });
    } else if (paused.has(r.key)) {
      out.push({ ...base, stage: 'paused', who: 'Paused · starts when you start it', act: 'start' });
    } else if (wait) {
      out.push({ ...base, stage: 'planned', who: `After ${wait.name}`, act: 'start' });
    } else {
      out.push({ ...base, stage: 'planned', who: next && full ? 'Next when a builder is free' : next ? 'Starts next' : 'In line', act: 'start', ...(next ? { next: true as const } : {}) });
      next = false;
    }
  }
  const total = out.length;
  const shipped = out.filter((r) => r.stage === 'shipped').length;
  const building = out.filter((r) => r.stage === 'building').length;
  const start = label(plan.labels['start']);
  const end = label(plan.labels['end']);
  const setting = await timeSetting(ctx.dbRead, p.orgId);
  const day = start && end && start <= today ? `Day ${Math.max(1, workdays(setting, start, today).length)} of ${workdays(setting, start, end).length}` : undefined;
  const ownerId = plan.owner?.kind === 'user' ? plan.owner.id : null;
  const owner = ownerId ? (await people(ctx, [ownerId])).get(ownerId) : undefined;
  const open = rows.flatMap((r, i) => (r.class === 'done' || r.class === 'parked' ? [] : [{ r, need: needs[i] }]));
  const f = await fitOf(ctx, p, { scope: plan.scope, ...(start ? { start } : {}), ...(end ? { end } : {}) }, open.map((o) => fitItem(o.r)), today, open.map((o) => o.need));
  const fit = f.have === undefined ? { tone: 'none' as const, text: `${hoursText(f.need)} h of work` } : f.need <= f.have ? { tone: 'ok' as const, text: `fits, ${hoursText(f.need)} of ${hoursText(f.have)} h` } : { tone: 'over' as const, text: `over by ${hoursText(f.need - f.have)} h, ${hoursText(f.need)} of ${hoursText(f.have)} h` };
  // Every builder the limit counts: the plan's first, then work at the same limit outside it.
  const inPlan = out.filter((r) => r.stage === 'building').map((r) => ({ label: r.who.split(' · ')[0]!, key: r.key, url: r.url }));
  const outsidePlan = builders.work.filter((w) => !out.some((r) => r.key === w.key)).map((w, i) => ({ label: `Builder ${inPlan.length + i + 1}`, key: w.key, url: itemUrl(w.workspace, w.key) }));
  const slots = [...inPlan, ...outsidePlan];
  return {
    key: plan.key,
    title: plan.title,
    url: itemUrl(pick.workspace, plan.key),
    ...(order[0] ? { order: order[0].key } : {}),
    meta: [day, start && end ? datesText(start, end, today) : undefined, owner].filter((x): x is string => !!x),
    shipped,
    building,
    total,
    fit,
    slots,
    limits: [`${builders.at} of ${builders.of ?? 'any'} at once`, spend?.line].filter(Boolean).join(' · '),
    rows: out,
    others: plans.filter((x) => x.id !== pick.id).map((x) => ({ key: x.key, title: x.title, href: `?roadmap=plan&plan=${encodeURIComponent(x.key)}` })),
  };
}

/** The reader's own move that finishes their item, by the state it takes it to; none when they have no such move. */
async function doneMove(ctx: AppContext, p: Principal, key: string): Promise<string | undefined> {
  const f = await findItem(ctx, p, key).catch(() => undefined);
  if (!f) return undefined;
  const done = new Set(f.kind.definition.states.filter((s) => s.class === 'done').map((s) => s.id));
  return openMoves(f.kind.definition, f.item, f.caller, await membersOf(ctx.db, p.orgId, f.kind.definition)).find((m) => done.has(m.to))?.to;
}
