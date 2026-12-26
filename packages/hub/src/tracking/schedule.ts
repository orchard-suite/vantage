/**
 * The Schedule's answer (VAN-3166): for each program a reader opens, its
 * open work in the lineup (VAN-3164, VAN-3165), its builders and what
 * each carries, what shipped today with its release, its limit and why,
 * and every gate that waits on the reader. It reads the facts here and
 * leaves the plan to schedule-plan.ts. It reads only what the reader may
 * see.
 */
import type { LaneRun, ScheduleData, ScheduleMove, ScheduleProgram, ScheduleTime } from '@vantage/layout';
import { minutesText, STUCK_QUIET } from '@vantage/layout';
import type { StateClass } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from './access.ts';
import { kindsIn, rootOf, type KindDef, type KindRow } from './kinds.ts';
import { OPEN_WAIT, WAIT_LINKS, WAIT_NAME } from './sql-rules.ts';
import { OPEN_ORDER } from './order-measures.ts';
import { placesIn, streamKinds } from './next.ts';
import { sizesOf, SIZE_SAMPLE, type SizeRow } from './sizes.ts';
import { restOf } from './worked.ts';
import { floorRuns, startOfToday, type FloorRun } from '../floor/read.ts';
import { laneRunOf, type LaneWindow } from '../floor/lane.ts';
import { NEWEST_RELEASE, releaseUnder } from './showcase-rules.ts';
import { itemUrl } from '../web/work-views.ts';
import { recordUrl } from '../decisions/read.ts';
import { limitsOf, seatsOf, steeringOf, treeOf } from '../steering/rules.ts';
import { untilOf, type Until } from '../steering/lift.ts';
import { planProgram, type PlanDone, type PlanItem, type PlanOrder, type PlanRun, type PlanShipped } from './schedule-plan.ts';
import { ASKS_PAGE, START_IT, waitingOnMe } from './mine.ts';
import { recordsWaitingOn } from '../decisions/rule.ts';
import { waitingElsewhere } from '../catalog/waits.ts';
import { ORDER_ITEMS } from './order-items.ts';
import { startingOf } from './starting.ts';

/** A program or a space the schedule draws, and the spaces whose items fall in it. */
export interface SchedulePlace {
  readonly id: string;
  readonly name: string;
  readonly workspaces: readonly string[];
  readonly open: number;
  /**
   * Which of those spaces' items are its own, by the scope each falls in: a
   * space can serve several programs, so a map's place holds only the items
   * under it. Absent, every item of its spaces is its own, as on a kind's own schedule.
   */
  readonly holds?: (workspace: string, scope: string | null) => boolean;
}

/** The kinds whose items are work a builder takes: not an order, a plan, a person's task, a goal, a date, or a card the hub raised. */
export const WORK_ROOT = "coalesce(k.root, '') not in ('order', 'plan', 'task', 'goal', 'milestone', 'insight', 'proposal', 'risk')";

/** The time a size's likely and late finish take when nothing of it was measured. */
const DRAWN_AT = { likely: 45, late: 90 } as const;

/** The newest shipped parts an initiative's answer names. */
const RECENT = 8;

/** The most starts, and the most stuck builders, a reader's gates name; every ask is named, since the page counts them as the Inbox does. */
const MOVES_MAX = 30;

/** How long one size takes: agent time measured on enough runs, else clock time, else a default, in minutes. */
export function timeOf(rows: readonly SizeRow[], size: string | undefined): ScheduleTime {
  const r = size ? rows.find((x) => x.size === size) : undefined;
  if (r?.time && r.time.timed >= SIZE_SAMPLE) return { likely: r.time.median / 60, late: Math.max(r.time.median, r.time.p85) / 60, from: 'agent' };
  const bound = r?.clock ?? r?.time;
  if (bound) return { likely: bound.median / 60, late: Math.max(bound.median, bound.p85) / 60, from: 'clock' };
  return { ...DRAWN_AT, from: 'none' };
}

/** One line on how each size's time was measured. */
function timesLine(kinds: ReadonlyMap<string, readonly SizeRow[]>): string {
  const measured = new Map<string, string>();
  const clocked = new Set<string>();
  for (const rows of kinds.values())
    for (const r of rows) {
      const t = timeOf(rows, r.size);
      if (t.from === 'agent' && !measured.has(r.size)) measured.set(r.size, `${r.size} ${minutesText(t.likely)} to ${minutesText(t.late)}`);
      if (t.from === 'clock') clocked.add(r.size);
    }
  const parts = [measured.size ? `Times come from measured sizes: ${[...measured.values()].join(', ')}, on ${SIZE_SAMPLE} runs or more each.` : 'No size has its agent time measured yet.'];
  const only = [...clocked].filter((s) => !measured.has(s));
  if (only.length) parts.push(`* marks ${only.join(', ')}, where only clock time bounds them.`);
  parts.push(`An item with no size, or a size never measured, is drawn at ${DRAWN_AT.likely} m.`);
  return parts.join(' ');
}

/** A program's limit and why, from the steering above it (VAN-3086): the lowest cap any scope sets. */
async function limitOf(ctx: AppContext, orgId: string): Promise<(program: string) => { cap?: number; why?: string; until?: string; walkins?: number }> {
  const [steering, tree] = await Promise.all([steeringOf(ctx.dbRead, orgId), treeOf(ctx.dbRead, orgId)]);
  return (program) => {
    let out: { cap?: number; why?: string; until?: string } = {};
    let walkins: number | undefined;
    for (const seat of seatsOf(program, tree, steering)) {
      const rules = steering.get(seat.dept)!.rules;
      const l = seat.dept === program ? { cap: rules.cap, why: rules.why, until: rules.until, walkins: rules.walkins } : seat.program === program ? limitsOf(rules, program) : undefined;
      if (l?.cap !== undefined && (out.cap === undefined || l.cap < out.cap)) out = { cap: l.cap, ...(l.why ? { why: l.why } : {}), ...(l.until ? { until: l.until } : {}) };
      // The walk-in limit is the nearest steering's that sets one, as the claim reads it (walk-in.ts).
      if (walkins === undefined && l?.walkins !== undefined) walkins = l.walkins;
    }
    return { ...out, ...(walkins !== undefined ? { walkins } : {}) };
  };
}

interface ItemRead {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly short: string | null;
  readonly state: string;
  readonly class: StateClass;
  readonly size: string | null;
  readonly horizon: string | null;
  readonly parent_id: string | null;
  readonly workspace: string;
  readonly workspace_id: string;
  readonly scope: string | null;
  readonly kind_id: string;
  readonly claim_run: string | null;
  readonly claimed_at: Date | null;
  readonly held: boolean;
  readonly asked: boolean;
  readonly waits: string[] | null;
  readonly frees: number;
  readonly plan: string | null;
}

/** The schedule of these places for one reader. */
export async function scheduleOf(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], opts: { readonly person: boolean; readonly top?: string }): Promise<ScheduleData> {
  const now = Date.now();
  const reach = await reachOf(ctx, p);
  const spaces = [...new Set(places.flatMap((x) => x.workspaces))];
  const vis = visibleWhere(reach, 3);
  const visOrders = visibleWhere(reach, 2);
  const today = startOfToday();
  const [items, done, orders, kindRows, runs, limit] = await Promise.all([
    // The open work, then its claims, waits, and what it frees, each read once for the whole set, never once an item.
    ctx.dbRead.query<ItemRead>(
      `with its as materialized (
         select i.id, i.key, i.title, i.labels ->> 'short' as short, i.state, i.class, i.labels ->> 'size' as size, i.labels ->> 'horizon' as horizon, i.parent_id,
                w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope, i.kind_id, case when i.claim_until > now() then i.claim_run end as claim_run,
                i.holders <> '[]'::jsonb as held, jsonb_array_length(i.questions) > 0 as asked,
                (with recursive up(id, parent_id, plan_id, d) as (select i.id, i.parent_id, i.plan_id, 0
                   union all select x.id, x.parent_id, x.plan_id, up.d + 1 from items x join up on x.id = up.parent_id where up.plan_id is null and up.d < 8)
                 select pk.key from up join items pk on pk.id = up.plan_id limit 1) as plan
           from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
          where i.org_id = $1 and i.workspace_id = any($2::text[]) and i.class in ('not-started', 'in-progress') and ${WORK_ROOT} and ${vis.sql}),
       claims as (select c.item_id, max(c.at) as at from item_events c where c.item_id in (select id from its) and c.type = 'claimed' group by 1),
       waits as (select l.item_id, array_agg(${WAIT_NAME}) as names from ${WAIT_LINKS} l where l.item_id in (select id from its) and ${OPEN_WAIT} group by 1),
       frees as (select l.target, count(*)::int as n from item_links l join items x on x.id = l.item_id join item_kinds xk on xk.id = x.kind_id
                  where l.target in (select id from its) and l.rel = 'waits-on' and x.class in ('not-started', 'in-progress') and coalesce(xk.root, '') <> 'order' group by 1)
       select its.*, claims.at as claimed_at, waits.names as waits, coalesce(frees.n, 0) as frees
         from its left join claims on claims.item_id = its.id left join waits on waits.item_id = its.id left join frees on frees.target = its.id`,
      [p.orgId, spaces, ...vis.params],
    ),
    ctx.dbRead.query<{ key: string; title: string; workspace: string; workspace_id: string; scope: string | null; run: string | null; release: string | null }>(
      `select i.key, i.title, w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope, (select c.data ->> 'run' from item_events c where c.item_id = i.id and c.type = 'claimed' order by c.position desc limit 1) as run, ${NEWEST_RELEASE} as release
         from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
        where i.org_id = $1 and i.workspace_id = any($2::text[]) and i.class = 'done' and i.state_since >= $${vis.params.length + 3} and ${WORK_ROOT} and ${vis.sql}
        order by i.state_since desc limit 100`,
      [p.orgId, spaces, ...vis.params, today],
    ),
    ctx.dbRead.query<{ id: string; key: string; title: string; workspace: string; walk_in: boolean; goals: string[]; plan: { key: string; title: string; workspace: string } | null }>(
      `select i.id, i.key, i.title, w.slug as workspace, coalesce(i.labels ->> 'walk_in' = 'yes', false) as walk_in,
              (select jsonb_build_object('key', pl.key, 'title', pl.title, 'workspace', pw.slug) from item_links l join items pl on pl.id = l.target join item_kinds pk on pk.id = pl.kind_id and pk.root = 'plan' join workspaces pw on pw.id = pl.workspace_id
                where l.item_id = i.id and l.rel = 'waits-on' order by l.ord limit 1) as plan,
              array(select t.key from ${ORDER_ITEMS} l join items t on t.id = l.item_id where l.order_id = i.id order by l.ord, l.rank collate "C", t.key) as goals
         from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
        where i.org_id = $1 and i.class = 'in-progress' and k.root = 'order' and ${visOrders.sql}`,
      [p.orgId, ...visOrders.params],
    ),
    kindsIn(ctx.dbRead, p.orgId, spaces),
    floorRuns(ctx, p, { since: today }),
    limitOf(ctx, p.orgId),
  ]);
  const parts = await shippedUnder(ctx, items, visibleWhere(reach, 2), opts.top);
  const defs = new Map(kindRows.map((k) => [k.id, k.definition as KindDef]));
  const kindAddress = new Map(kindRows.map((k) => [k.id, k.address]));
  const [order, starts, handouts] = await Promise.all([
    placesIn(ctx.dbRead, p.orgId, await streamKinds(ctx.dbRead, p.orgId)),
    startingOf(ctx, ctx.dbRead, p.orgId, items.filter((i) => !i.claim_run && !i.held && !i.asked).map((i) => i.id)),
    ctx.dbRead.query<{ id: string; handout: { name?: string; items?: string[] } | null; order: string | null }>(
      `select r.id, r.handout, coalesce(r.handout ->> 'order', (select o.key from items o join item_kinds k on k.id = o.kind_id where o.org_id = r.org_id and o.labels ->> 'from' = 'run:' || r.id and ${OPEN_ORDER} order by o.created_at desc limit 1)) as "order"
         from runs r where r.org_id = $1 and r.id = any($2::text[])`,
      [p.orgId, runs.map((r) => r.id)],
    ),
  ]);
  // Every kind's sizes at once, so what each reads goes in one statement for all of them.
  const drawn = [...new Set(items.map((i) => i.kind_id))].flatMap((id) => kindRows.filter((x) => x.id === id));
  const sized = new Map<string, SizeRow[]>(await Promise.all(drawn.map(async (k) => [k.id, await sizesOf(ctx, p, k)] as const)));
  const handoutOf = new Map(handouts.map((h) => [h.id, h]));
  const planRun = (r: (typeof runs)[number]): PlanRun => {
    const h = handoutOf.get(r.id);
    return {
      id: r.id,
      name: r.name,
      live: r.state === 'working' && r.live,
      heard: r.heard,
      waits: r.waits !== null,
      ...(r.claimed && r.item ? { claimed: r.item.key } : {}),
      handout: (h?.handout?.items ?? []).map((k) => k.toUpperCase()),
      ...(h?.order ? { order: h.order } : {}),
      ...(h?.handout?.name ? { handoutName: h.handout.name } : {}),
    };
  };
  const allRuns = runs.filter((r) => r.state === 'working' && r.live).map(planRun);
  const steerable = new Set([...reach.roles.entries()].filter(([, role]) => role === 'author').map(([id]) => id));
  // What ends each limit, by its title and link, while it has not ended (VAN-3173).
  const untils = new Map<string, Until>();
  for (const u of new Set(places.flatMap((x) => limit(x.id).until ?? []))) {
    const read = await untilOf(ctx, p.orgId, u);
    if (read && !read.ended) untils.set(u, read);
  }
  const names = await namesOf(ctx, p, [...new Set(items.flatMap((i) => i.waits ?? []))], [...reach.roles.keys()], vis);
  const programs: ScheduleProgram[] = places.map((place) => {
    const mine = new Set(place.workspaces);
    const owns = (i: { readonly workspace_id: string; readonly scope: string | null }): boolean => mine.has(i.workspace_id) && (place.holds?.(i.workspace_id, i.scope) ?? true);
    const its = items.filter(owns);
    const keys = new Set(its.map((i) => i.key));
    const planItems: PlanItem[] = its.map((i) => {
      const def = defs.get(i.kind_id);
      const at = order.get(i.id);
      const start = starts.get(i.id);
      return {
        id: i.id,
        key: i.key,
        title: i.title,
        ...(i.short ? { short: i.short } : {}),
        url: itemUrl(i.workspace, i.key),
        ...(kindAddress.get(i.kind_id) ? { kind: kindAddress.get(i.kind_id)! } : {}),
        state: i.state,
        stateText: def?.states.find((s) => s.id === i.state)?.text ?? i.state,
        class: i.class,
        ...(i.size ? { size: i.size } : {}),
        ...(i.horizon ? { horizon: i.horizon } : {}),
        ...(i.parent_id ? { parentId: i.parent_id } : {}),
        ...(at ? { at: at.at } : {}),
        waits: i.waits ?? [],
        frees: i.frees,
        asked: i.asked,
        resting: def !== undefined && restOf(def) === i.state && !i.claim_run && !i.held && start?.starting.step !== 'opening',
        ...(i.claim_run ? { claimRun: i.claim_run } : {}),
        ...(i.claimed_at ? { claimedAt: new Date(i.claimed_at).toISOString() } : {}),
        held: i.held,
        ...(start ? { starting: start.starting, ...(start.order ? { startedIn: start.order } : {}) } : {}),
        ...(i.plan ? { plan: i.plan } : {}),
        time: timeOf(sized.get(i.kind_id) ?? [], i.size ?? undefined),
      };
    });
    const planOrders: PlanOrder[] = orders.filter((o) => o.goals.some((g) => keys.has(g))).map((o) => ({ id: o.id, key: o.key, title: o.title, url: itemUrl(o.workspace, o.key), goals: o.goals, ...(o.walk_in ? { walkIn: true as const } : {}), ...(o.plan ? { plan: { key: o.plan.key, title: o.plan.title, url: itemUrl(o.plan.workspace, o.plan.key) } } : {}) }));
    const planDone: PlanDone[] = done.filter(owns).map((d) => {
      const rel = releaseUnder(d.release);
      return { key: d.key, title: d.title, url: itemUrl(d.workspace, d.key), ...(rel ? { release: rel.tag } : {}), ...(d.run ? { run: d.run } : {}) };
    });
    const ordersKind = kindRows.find((k) => mine.has(k.workspace_id) && rootOf(k.definition as KindDef) === 'order');
    const l = limit(place.id);
    const ends = l.until ? untils.get(l.until) : undefined;
    const plan = planProgram({
      program: { id: place.id, name: place.name, open: place.open, names, ...(l.cap !== undefined ? { cap: l.cap } : {}), ...(l.why ? { why: l.why } : {}), ...(ends ? { until: { key: ends.ref, title: ends.title, url: ends.url } } : {}), ...(l.walkins !== undefined ? { walkins: l.walkins } : {}), steer: place.workspaces.some((w) => steerable.has(w)), ...(ordersKind ? { orders: ordersKind.address } : {}) },
      items: planItems,
      parts,
      ...(opts.top ? { top: opts.top } : {}),
      runs: allRuns.filter((r) => (r.claimed && keys.has(r.claimed)) || r.handout.some((k) => keys.has(k)) || (r.order !== undefined && planOrders.some((o) => o.key === r.order)) || planDone.some((d) => d.run === r.id)),
      orders: planOrders,
      done: planDone,
      now,
    });
    return withToday(plan, runs, planDone, { start: today.getTime(), end: now }, now);
  });
  return { now: new Date(now).toISOString(), programs, moves: await movesOf(ctx, p, programs, spaces, opts.person), times: timesLine(sized) };
}

/**
 * What each initiative shipped (VAN-3180): every done part under its top
 * item, at any depth, that the reader may see; how many, and the newest
 * with the day each shipped. A top is an open item with open parts whose
 * own parent is not open, and the item a run sheet asks for. `vis` is the
 * reader's sight, its parameters from $2.
 */
async function shippedUnder(ctx: AppContext, items: readonly ItemRead[], vis: { readonly sql: string; readonly params: unknown[] }, top?: string): Promise<Map<string, PlanShipped>> {
  const open = new Set(items.map((i) => i.id));
  const parents = new Set(items.flatMap((i) => i.parent_id ?? []));
  const tops = items.filter((i) => parents.has(i.id) && (i.key === top || !(i.parent_id && open.has(i.parent_id))));
  if (!tops.length) return new Map();
  const rows = await ctx.dbRead.query<{ top: string; key: string; title: string; workspace: string; at: Date; n: number; nth: number }>(
    `with recursive under as (
       select c.id, c.parent_id as top from items c where c.parent_id = any($1::text[])
       union all
       select c.id, u.top from under u join items c on c.parent_id = u.id
     ), done as (
       select u.top, i.key, i.title, w.slug as workspace, i.state_since as at,
              count(*) over (partition by u.top)::int as n,
              row_number() over (partition by u.top order by i.state_since desc) as nth
         from under u join items i on i.id = u.id join workspaces w on w.id = i.workspace_id
        where i.class = 'done' and ${vis.sql}
     )
     select * from done where nth <= ${RECENT}`,
    [tops.map((t) => t.id), ...vis.params],
  );
  const keyOf = new Map(tops.map((t) => [t.id, t.key]));
  const out = new Map<string, PlanShipped>();
  for (const r of rows) {
    const k = keyOf.get(r.top)!;
    const had = out.get(k);
    out.set(k, { shipped: r.n, recent: [...(had?.recent ?? []), { key: r.key, title: r.title, url: itemUrl(r.workspace, r.key), at: new Date(r.at).toISOString() }] });
  }
  return out;
}

/** The title and page of each thing these items wait on, as the reader may see it: an item by its key, a record by its citation. A run or a ticket keeps its bare name. */
async function namesOf(ctx: AppContext, p: Principal, keys: readonly string[], spaces: readonly string[], vis: { readonly sql: string; readonly params: unknown[] }): Promise<Record<string, { title: string; url: string }>> {
  if (!keys.length) return {};
  const [items, records] = await Promise.all([
    ctx.dbRead.query<{ key: string; title: string; short: string | null; workspace: string }>(
      `select i.key, i.title, i.labels ->> 'short' as short, w.slug as workspace from items i join workspaces w on w.id = i.workspace_id
        where i.org_id = $1 and i.key = any($2::text[]) and ${vis.sql}`,
      [p.orgId, keys, ...vis.params],
    ),
    ctx.dbRead.query<{ ref: string; title: string; workspace: string }>(
      `select g.prefix || '-' || lpad(d.number::text, 4, '0') as ref, d.title, w.slug as workspace
         from decisions d join decision_registries g on g.id = d.registry_id join workspaces w on w.id = g.workspace_id
        where g.org_id = $1 and g.prefix || '-' || lpad(d.number::text, 4, '0') = any($2::text[]) and g.workspace_id = any($3::text[])`,
      [p.orgId, keys, spaces],
    ),
  ]);
  return Object.fromEntries([
    ...items.map((r) => [r.key, { title: r.short ?? r.title, url: itemUrl(r.workspace, r.key) }] as const),
    ...records.map((r) => [r.ref, { title: r.title, url: recordUrl(r.workspace, r.ref) }] as const),
  ]);
}

/** What the reader does on a wait the hub found, from the moves it names. */
function actOf(labels: readonly string[], approves: boolean): ScheduleMove['act'] {
  if (labels.includes('answer its question')) return 'answer';
  if (approves) return 'approve';
  if (labels.includes(START_IT)) return 'start';
  return 'review';
}

/** Every gate that waits on the reader in these places, and every builder that looks stuck, each with its act. */
async function movesOf(ctx: AppContext, p: Principal, programs: readonly ScheduleProgram[], spaces: readonly string[], person: boolean): Promise<ScheduleMove[]> {
  const w = await waitingOnMe(ctx, p, 200);
  const rows = w.keys.length
    ? await ctx.dbRead.query<{ key: string; title: string; workspace: string }>('select i.key, i.title, s.slug as workspace from items i join workspaces s on s.id = i.workspace_id where i.org_id = $1 and i.key = any($2::text[]) and i.workspace_id = any($3::text[])', [p.orgId, w.keys, [...spaces]])
    : [];
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const out: ScheduleMove[] = w.keys.flatMap((k) => {
    const r = byKey.get(k);
    if (!r) return [];
    const labels = w.why[k] ?? [];
    return [{ act: actOf(labels, w.approvals.includes(k)), key: k, title: r.title, url: itemUrl(r.workspace, k), says: labels.join(', ') }];
  });
  if (person) {
    const records = await recordsWaitingOn(ctx, p, ASKS_PAGE);
    for (const r of records.rows) out.push({ act: 'rule', key: r.ref, title: r.title, url: r.url, says: r.promotion ? 'its promotion waits on your ruling' : 'it waits on your ruling' });
    const elsewhere = await waitingElsewhere(ctx, p);
    for (const a of elsewhere?.rows ?? []) out.push({ act: 'apply', key: a.key, title: a.title, ...(a.url ? { url: a.url } : {}), says: a.reason ?? `waits on your approval in ${a.source}` });
  }
  for (const prog of programs)
    for (const c of Object.values(prog.cards)) {
      const lane = prog.lanes.find((l) => l.id === c.lane);
      if (!c.live?.stuck || !lane?.builder) continue;
      out.push({ act: 'nudge', key: c.key, title: c.title, ...(c.url ? { url: c.url } : {}), says: `${lane.builder.name} has been quiet ${minutesText(c.live.quiet)}, past its size; quiet over ${STUCK_QUIET} m looks stuck`, run: lane.builder.run });
    }
  const some = (act: ScheduleMove['act']): ScheduleMove[] => out.filter((m) => m.act === act).slice(0, MOVES_MAX);
  return [...out.filter((m) => m.act !== 'start' && m.act !== 'nudge'), ...some('start'), ...some('nudge')];
}

/** Each lane's builder run today, and the program's runs that shipped its work and hold no lane, as the one lane of runs draws them (VAN-5059 point 8). */
function withToday(plan: ScheduleProgram, runs: readonly FloorRun[], done: readonly PlanDone[], w: LaneWindow, now: number): ScheduleProgram {
  const byId = new Map(runs.map((r) => [r.id, r]));
  const lane = (id: string | undefined): LaneRun[] => {
    const r = id ? byId.get(id) : undefined;
    const l = r ? laneRunOf(r, w, now) : null;
    return l ? [l] : [];
  };
  const held = new Set(plan.lanes.flatMap((l) => (l.builder ? [l.builder.run] : [])));
  const rest = [...new Set(done.flatMap((d) => (d.run && !held.has(d.run) ? [d.run] : [])))].flatMap(lane);
  return { ...plan, lanes: plan.lanes.map((l) => ({ ...l, today: lane(l.builder?.run) })), ...(rest.length ? { today: rest } : {}) };
}
