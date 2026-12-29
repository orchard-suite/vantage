/**
 * The Schedule's answer (VAN-3166): for each program a reader opens, its
 * open work in the lineup (VAN-3164, VAN-3165), its builders and what
 * each carries, what shipped today with its release, its limit and why,
 * and every gate that waits on the reader. It reads the facts here and
 * leaves the plan to schedule-plan.ts. It reads only what the reader may
 * see.
 */
import type { LaneRun, Starting, ScheduleData, ScheduleMove, ScheduleProgram, ScheduleTime } from '@vantage/layout';
import { minutesText, STUCK_QUIET } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere, type Found, type Reach } from './access.ts';
import { pressIn } from './start-asks.ts';
import { kindHome } from './scope-map.ts';
import { kindsIn, type KindDef, type KindRow } from './kinds.ts';
import { partRows, workRows, WORK_ROOT, type PartRow, type WorkRow } from './open-rows.ts';
import { placesIn, placesOf, streamKinds, type Place } from './next.ts';
import { sizeTimesIn, SIZE_SAMPLE, type SizeRow } from './sizes.ts';
import { restOf } from './worked.ts';
import { asLive, floorRuns, liveOn, startOfToday, type FloorRun, type LiveRun } from '../floor/read.ts';
import { laneRunOf, type LaneWindow } from '../floor/lane.ts';
import { NEWEST_RELEASE, releaseUnder } from './showcase-rules.ts';
import { itemUrl } from '../web/work-views.ts';
import { recordUrl } from '../decisions/read.ts';
import { limitsOf, seatsOf, steeringOf, treeOf } from '../steering/rules.ts';
import { untilOf, type Until } from '../steering/lift.ts';
import { planProgram, PROGRAM_ITEMS, streamsOf, type PlanDone, type PlanGroup, type PlanItem, type PlanRun, type PlanShipped } from './schedule-plan.ts';
import { deskOf } from '../desk/held.ts';
import { ITEM_FORMS, type DeskRow } from '../desk/queue.ts';
import { isAsk } from '../desk/words.ts';
import { spaces as spacesOf } from '../shared/facts.ts';
import { recordsWaitingOn } from '../decisions/rule.ts';
import { waitingElsewhere } from '../catalog/waits.ts';
import { GO_OPEN, shownGroup, WALKED_IN } from './go.ts';
import { startingOf, type ItemStart } from './starting.ts';
import type { HoldingPlan } from './plans.ts';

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

/** The started work as the schedule groups it: each group's items in the order they were started, named by its running plan, else by its first item. */
function goGroups(rows: readonly StartedRow[]): PlanGroup[] {
  const by = new Map<string, StartedRow[]>();
  for (const r of rows) by.set(r.grp, [...(by.get(r.grp) ?? []), r]);
  return [...by.entries()].map(([id, its]) => {
    const first = its[0]!;
    const plan = first.plan ? { key: first.plan.key, title: first.plan.title, url: itemUrl(first.plan.workspace, first.plan.key) } : undefined;
    return { id, key: plan?.key ?? first.key, title: plan?.title ?? first.title, url: plan?.url ?? itemUrl(first.workspace, first.key), goals: its.map((r) => r.key), ...(first.walk_in ? { walkIn: true as const } : {}), ...(plan ? { plan } : {}) };
  });
}

/** An item of started work, and the run and the running plan that started it. */
interface StartedRow {
  readonly grp: string;
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly walk_in: boolean;
  readonly run: string | null;
  readonly plan: { readonly key: string; readonly title: string; readonly workspace: string } | null;
}

/** The work people started, by the group the check carries whole (go.ts): a running plan's, a walk-in, or one conversation's starts. */
function startedWork(ctx: AppContext, orgId: string, reach: Reach): Promise<StartedRow[]> {
  const vis = visibleWhere(reach, 2);
  return ctx.dbRead.query<StartedRow>(
    `select ${shownGroup('g')} as grp, g.key, g.title, w.slug as workspace, ${WALKED_IN} as walk_in, case when g.go ->> 'from' like 'run:%' then substr(g.go ->> 'from', 5) end as run,
            (select jsonb_build_object('key', pl.key, 'title', pl.title, 'workspace', pw.slug) from items pl join workspaces pw on pw.id = pl.workspace_id where pl.id = g.go ->> 'plan') as plan
       from items g join items i on i.id = g.id join workspaces w on w.id = g.workspace_id
      where g.org_id = $1 and ${GO_OPEN} and ${vis.sql}
      order by g.go ->> 'at', g.key`,
    [orgId, ...vis.params],
  );
}

/** What a schedule is drawn from, read for whole places or for one item. */
interface Facts {
  readonly items: readonly WorkRow[];
  readonly started: readonly StartedRow[];
  readonly kindRows: readonly KindRow[];
  /** Each item's place in its program's lineup, by id. */
  readonly order: ReadonlyMap<string, Place>;
  readonly starts: ReadonlyMap<string, ItemStart>;
  readonly parts: Map<string, PlanShipped>;
  /** The runs at work now. */
  readonly live: readonly LiveRun[];
  /** Whole places alone: what finished today, today's runs, and each program's limit. */
  readonly done: readonly DoneRow[];
  readonly runs: readonly FloorRun[];
  readonly limit: Awaited<ReturnType<typeof limitOf>>;
}

interface DoneRow {
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly workspace_id: string;
  readonly scope: string | null;
  readonly run: string | null;
  readonly release: string | null;
}

/** The items whose start may not be over: nobody holds them. One that asks a question of its own has no start under way, which the read of starts says (starting.ts). */
const unheld = (items: readonly WorkRow[]): string[] => items.filter((i) => !i.claim_run && !i.held).map((i) => i.id);

/** The schedule of these places for one reader. */
export async function scheduleOf(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], opts: { readonly person: boolean }): Promise<ScheduleData> {
  const reach = await reachOf(ctx, p);
  const spaces = [...new Set(places.flatMap((x) => x.workspaces))];
  const vis = visibleWhere(reach, 3);
  const today = startOfToday();
  const [items, done, started, kindRows, runs, limit] = await Promise.all([
    workRows(ctx, p, spaces),
    ctx.dbRead.query<DoneRow>(
      `select i.key, i.title, w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope, (select c.data ->> 'run' from item_events c where c.item_id = i.id and c.type = 'claimed' order by c.position desc limit 1) as run, ${NEWEST_RELEASE} as release
         from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
        where i.org_id = $1 and i.workspace_id = any($2::text[]) and i.class = 'done' and i.state_since >= $${vis.params.length + 3} and ${WORK_ROOT} and ${vis.sql}
        order by i.state_since desc limit 100`,
      [p.orgId, spaces, ...vis.params, today],
    ),
    startedWork(ctx, p.orgId, reach),
    kindsIn(ctx.dbRead, p.orgId, spaces),
    floorRuns(ctx, p, { since: today }),
    limitOf(ctx, p.orgId),
  ]);
  const lineup = await streamKinds(ctx.dbRead, p.orgId);
  const [order, starts, parts, handouts] = await Promise.all([
    placesOf(ctx.dbRead, p.orgId, lineup, items),
    startingOf(ctx, ctx.dbRead, p.orgId, unheld(items)),
    shippedUnder(ctx, p.orgId, items, visibleWhere(reach, 2)),
    ctx.dbRead.query<{ id: string; handout: LiveRun['handout'] }>('select r.id, r.handout from runs r where r.org_id = $1 and r.id = any($2::text[])', [p.orgId, runs.map((r) => r.id)]),
  ]);
  const handoutOf = new Map(handouts.map((h) => [h.id, h.handout]));
  const live = runs.filter((r) => r.state === 'working' && r.live).map((r) => asLive(r, handoutOf.get(r.id) ?? null));
  const { programs, times } = await drawn(ctx, p, reach, places, { items, started, kindRows, order, starts, parts, live, done, runs, limit });
  return { now: new Date().toISOString(), programs, moves: await movesOf(ctx, p, programs, spaces, opts.person), times };
}

/**
 * An item's own schedule: its program's place with the item as an epic of
 * its own, for its run sheet (VAN-3181). It reads the item, its open parts,
 * and what they wait on or what waits on them, never the program's other
 * work (VAN-3123): no limit, no gates, and nothing the program finished
 * today. Its parts run in the order the whole schedule gives them.
 */
export const itemSchedule = async (ctx: AppContext, p: Principal, f: Found): Promise<ScheduleData> => (await itemPlan(ctx, p, f)).schedule;

/** One open part directly under an item, with what its own page's groups read of it (web/item-epic.ts). */
export interface OpenPart extends Pick<PartRow, 'key' | 'title' | 'size' | 'priority' | 'ready' | 'starts' | 'builds' | 'stands' | 'asked'> {
  /** What it asks is a step someone does, never an answer. */
  readonly step?: boolean;
  readonly url: string;
  /** The open work under it, by key: a part with parts of its own is one builder's, whole. */
  readonly under: readonly string[];
  /** What it waits on that is still open, by name. */
  readonly waits: readonly string[];
  /** A person or a run holds it, or work under it. */
  readonly held: boolean;
  /** The run at work on it that the reader may see. */
  readonly run?: string;
  readonly starting?: Starting;
}

/** An item's own schedule, and its open parts one by one. */
export interface ItemPlan {
  readonly schedule: ScheduleData;
  readonly parts: readonly OpenPart[];
}

export async function itemPlan(ctx: AppContext, p: Principal, f: Found): Promise<ItemPlan> {
  const reach = await reachOf(ctx, p);
  const [home, lineup] = await Promise.all([kindHome(ctx, p, f.kind), streamKinds(ctx.dbRead, p.orgId)]);
  const [items, kindRows] = await Promise.all([partRows(ctx, p, home.workspaces, f.item.id), kindsIn(ctx.dbRead, p.orgId, home.workspaces)]);
  const pressed = items.some((i) => i.pressed);
  const [order, starts, parts, [started, live]] = await Promise.all([
    placesIn(ctx.dbRead, p.orgId, lineup, [f.item.id, ...items.filter((i) => i.outside).map((i) => i.id)]),
    pressed ? startingOf(ctx, ctx.dbRead, p.orgId, unheld(items)) : new Map<string, ItemStart>(),
    shippedUnder(ctx, p.orgId, items, visibleWhere(reach, 2), f.item.key),
    startedOn(ctx, p, reach, items, pressed),
  ]);
  const place = { ...home, open: items.filter((i) => !i.outside && home.workspaces.includes(i.workspace_id)).length };
  const { programs, times } = await drawn(ctx, p, reach, [place], { items, started, kindRows, order, starts, parts, live, done: [], runs: [], limit: () => ({}) }, f.item.key);
  return { schedule: { now: new Date().toISOString(), programs, moves: [], times }, parts: openParts(f.item.id, items, starts, live) };
}

/** The open parts directly under an item, each with the work under it. */
function openParts(id: string, items: readonly PartRow[], starts: ReadonlyMap<string, ItemStart>, live: readonly LiveRun[]): OpenPart[] {
  const below = new Map<string, PartRow[]>();
  for (const i of items) if (i.parent_id) (below.get(i.parent_id) ?? below.set(i.parent_id, []).get(i.parent_id)!).push(i);
  const all = (x: PartRow): PartRow[] => (below.get(x.id) ?? []).flatMap((y) => [y, ...all(y)]);
  return (below.get(id) ?? []).map((x): OpenPart => {
    const under = all(x);
    const its = [x, ...under];
    const run = live.find((r) => its.some((y) => r.claimed === y.key || y.claim_run === r.id)) ?? live.find((r) => !r.claimed && r.handout?.items?.some((k) => k.toUpperCase() === x.key));
    const starting = its.map((y) => starts.get(y.id)?.starting).find((s) => s?.step === 'opening') ?? starts.get(x.id)?.starting;
    return {
      key: x.key, title: x.title, size: x.size, priority: x.priority, ready: x.ready, starts: x.starts, builds: x.builds, stands: x.stands, asked: x.asked, step: x.step,
      url: itemUrl(x.workspace, x.key),
      under: under.map((y) => y.key),
      waits: x.waits ?? [],
      held: its.some((y) => y.held || !!y.claim_run),
      ...(run ? { run: run.id } : {}),
      ...(starting ? { starting } : {}),
    };
  });
}

/** The started work these items are in, and the runs at work on them: the ones that claim one, were handed one, or started that work. */
async function startedOn(ctx: AppContext, p: Principal, reach: Reach, items: readonly WorkRow[], pressed: boolean): Promise<[StartedRow[], LiveRun[]]> {
  const started = pressed ? await startedWork(ctx, p.orgId, reach) : [];
  const keys = items.map((i) => i.key);
  const theirs = new Set(started.filter((s) => keys.includes(s.key)).map((s) => s.grp));
  return [started, await liveOn(ctx, p, keys, [...items.flatMap((i) => i.claim_run ?? []), ...started.flatMap((s) => (s.run && theirs.has(s.grp) ? [s.run] : []))])];
}

/** The programs of these places, planned from what was read; `top` is an item to draw as an epic of its own. */
async function drawn(ctx: AppContext, p: Principal, reach: Reach, places: readonly SchedulePlace[], facts: Facts, top?: string): Promise<{ readonly programs: ScheduleProgram[]; readonly times: string }> {
  const { items, started, kindRows, order, starts, parts, done, runs, limit } = facts;
  const now = Date.now();
  const defs = new Map(kindRows.map((k) => [k.id, k.definition as KindDef]));
  const kindAddress = new Map(kindRows.map((k) => [k.id, k.address]));
  const groups = goGroups(started);
  const groupOfKey = new Map(groups.flatMap((g) => g.goals.map((k) => [k, g] as const)));
  const groupOfRun = new Map(started.flatMap((s) => (s.run ? [[s.run, groupOfKey.get(s.key)!] as const] : [])));
  // An item with no size takes the default, so an item's own schedule reads what sizes took only for a kind with a sized one here.
  const sizedKinds = new Set(items.filter((i) => !top || i.size).map((i) => i.kind_id));
  const sized = await sizeTimesIn(ctx, p, kindRows.filter((k) => sizedKinds.has(k.id)));
  const allRuns = facts.live.map(
    (r): PlanRun => ({
      id: r.id,
      name: r.name,
      live: true,
      heard: r.heard,
      waits: r.waits,
      ...(r.claimed ? { claimed: r.claimed } : {}),
      handout: (r.handout?.items ?? []).map((k) => k.toUpperCase()),
      ...(groupOfRun.has(r.id) ? { group: groupOfRun.get(r.id)!.key } : {}),
      ...(r.handout?.name ? { handoutName: r.handout.name } : {}),
    }),
  );
  const steerable = new Set([...reach.roles.entries()].filter(([, role]) => role === 'author').map(([id]) => id));
  const press = await pressIn(ctx, p, [...steerable].filter((id) => places.some((x) => x.workspaces.includes(id))));
  // A program asks for a yes only where its reader starts builders in none of the spaces they edit.
  const asksIn = (spaces: readonly string[]): { readonly asks?: string } => {
    const theirs = spaces.filter((w) => steerable.has(w));
    return theirs.length && theirs.every((w) => press.has(w)) ? { asks: press.get(theirs[0]!)!.who } : {};
  };
  // What ends each limit, by its title and link, while it has not ended (VAN-3173).
  const untils = new Map<string, Until>();
  for (const u of new Set(places.flatMap((x) => limit(x.id).until ?? []))) {
    const read = await untilOf(ctx, p.orgId, u);
    if (read && !read.ended) untils.set(u, read);
  }
  // An open part with none of its own is drawn as a card, which says its title: an item's own schedule reads the names of the rest alone.
  const above = new Set(items.flatMap((i) => i.parent_id ?? []));
  const cards = new Set(top && items.length <= PROGRAM_ITEMS ? items.filter((i) => !above.has(i.id)).map((i) => i.key) : []);
  const names = await namesOf(ctx, p, [...new Set(items.flatMap((i) => i.waits ?? []))].filter((k) => !cards.has(k)), [...reach.roles.keys()], reach);
  const epics = streamsOf(items.map((i) => ({ id: i.id, key: i.key, ...(i.parent_id ? { parentId: i.parent_id } : {}) })), top);
  // Each space's items once, so a person's schedule of a hundred places never walks every item for each.
  const inSpace = new Map<string, WorkRow[]>();
  for (const i of items) (inSpace.get(i.workspace_id) ?? inSpace.set(i.workspace_id, []).get(i.workspace_id)!).push(i);
  const programs: ScheduleProgram[] = places.map((place) => {
    const mine = new Set(place.workspaces);
    const owns = (i: { readonly workspace_id: string; readonly scope: string | null }): boolean => mine.has(i.workspace_id) && (place.holds?.(i.workspace_id, i.scope) ?? true);
    const its = place.workspaces.flatMap((w) => (inSpace.get(w) ?? []).filter(owns));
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
        ...(start ? { starting: start.starting, ...(groupOfKey.has(i.key) ? { startedIn: groupOfKey.get(i.key)!.id } : {}) } : {}),
        ...(i.plan ? { plan: i.plan } : {}),
        time: timeOf(sized.get(i.kind_id) ?? [], i.size ?? undefined),
      };
    });
    const planGroups = groups.filter((o) => o.goals.some((g) => keys.has(g)));
    const planDone: PlanDone[] = done.filter(owns).map((d) => {
      const rel = releaseUnder(d.release);
      return { key: d.key, title: d.title, url: itemUrl(d.workspace, d.key), ...(rel ? { release: rel.tag } : {}), ...(d.run ? { run: d.run } : {}) };
    });
    const l = limit(place.id);
    const ends = l.until ? untils.get(l.until) : undefined;
    const plan = planProgram({
      program: { id: place.id, name: place.name, open: place.open, names, ...(l.cap !== undefined ? { cap: l.cap } : {}), ...(l.why ? { why: l.why } : {}), ...(ends ? { until: { key: ends.ref, title: ends.title, url: ends.url } } : {}), ...(l.walkins !== undefined ? { walkins: l.walkins } : {}), steer: place.workspaces.some((w) => steerable.has(w)), ...asksIn(place.workspaces) },
      items: planItems,
      epics,
      parts,
      ...(top ? { top } : {}),
      runs: allRuns.filter((r) => (r.claimed && keys.has(r.claimed)) || r.handout.some((k) => keys.has(k)) || (r.group !== undefined && planGroups.some((o) => o.key === r.group)) || planDone.some((d) => d.run === r.id)),
      groups: planGroups,
      done: planDone,
      now,
    });
    return withToday(plan, runs, planDone, { start: startOfToday().getTime(), end: now }, now);
  });
  // Each epic names the plans that hold its work (VAN-3211), read from the open rows already in hand.
  const holding = plansUnder(items);
  const named = programs.map((x) => ({ ...x, streams: x.streams.map((st) => (holding.get(st.key)?.length ? { ...st, plans: holding.get(st.key)! } : st)) }));
  return { programs: named, times: timesLine(sized) };
}

/**
 * What each initiative shipped (VAN-3180): every done part under its top
 * item, at any depth, that the reader may see; how many, and the newest
 * with the day each shipped. A top is an open item with open parts whose
 * own parent is not open, or the one item a run sheet asks for. `vis` is the
 * reader's sight, its parameters from $2.
 */
async function shippedUnder(ctx: AppContext, orgId: string, items: readonly WorkRow[], vis: { readonly sql: string; readonly params: unknown[] }, top?: string): Promise<Map<string, PlanShipped>> {
  const open = new Set(items.map((i) => i.id));
  const parents = new Set(items.flatMap((i) => i.parent_id ?? []));
  const tops = items.filter((i) => parents.has(i.id) && (top ? i.key === top : !(i.parent_id && open.has(i.parent_id))));
  if (!tops.length) return new Map();
  // Each part is read once, on the way down and by its parent's index, with whether it is done and the reader may see it.
  const part = `i.key, i.title, i.workspace_id, i.state_since as at, (i.class = 'done' and ${vis.sql}) as seen`;
  const rows = await ctx.dbRead.query<{ top: string; key: string; title: string; workspace_id: string; at: number; n: number }>(
    `with recursive under as (
       select i.id, i.parent_id as top, ${part} from items i where i.parent_id = any($1::text[])
       union all
       select x.id, u.top, x.key, x.title, x.workspace_id, x.at, x.seen from under u cross join lateral (select i.id, ${part} from items i where i.parent_id = u.id offset 0) x
     ), done as (
       select u.top, u.key, u.title, u.workspace_id, floor(extract(epoch from u.at) * 1000)::float8 as at,
              count(*) over (partition by u.top)::int as n,
              row_number() over (partition by u.top order by u.at desc) as nth
         from under u where u.seen
     )
     select top, key, title, workspace_id, at, n from done where nth <= ${RECENT}`,
    [tops.map((t) => t.id), ...vis.params],
  );
  const keyOf = new Map(tops.map((t) => [t.id, t.key]));
  const { byId } = await spacesOf(ctx.dbRead, orgId);
  const out = new Map<string, PlanShipped>();
  for (const r of rows) {
    const k = keyOf.get(r.top)!;
    const had = out.get(k);
    out.set(k, { shipped: r.n, recent: [...(had?.recent ?? []), { key: r.key, title: r.title, url: itemUrl(byId.get(r.workspace_id)?.slug ?? '', r.key), at: new Date(r.at).toISOString() }] });
  }
  return out;
}

/** The title and page of each thing these items wait on, as the reader may see it: an item by its key, a record by its citation. A run or a ticket keeps its bare name. */
async function namesOf(ctx: AppContext, p: Principal, keys: readonly string[], spaces: readonly string[], reach: Reach): Promise<Record<string, { title: string; url: string }>> {
  if (!keys.length) return {};
  const vis = visibleWhere(reach, 4);
  const rows = await ctx.dbRead.query<{ key: string; title: string; workspace: string; record: boolean }>(
    `select i.key, coalesce(i.labels ->> 'short', i.title) as title, w.slug as workspace, false as record from items i join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.key = any($2::text[]) and ${vis.sql}
     union all
     select g.prefix || '-' || lpad(d.number::text, 4, '0'), d.title, w.slug, true
       from decisions d join decision_registries g on g.id = d.registry_id join workspaces w on w.id = g.workspace_id
      where g.org_id = $1 and g.prefix || '-' || lpad(d.number::text, 4, '0') = any($2::text[]) and g.workspace_id = any($3::text[])`,
    [p.orgId, keys, spaces, ...vis.params],
  );
  return Object.fromEntries(rows.map((r) => [r.key, { title: r.title, url: r.record ? recordUrl(r.workspace, r.key) : itemUrl(r.workspace, r.key) }]));
}

/** What the reader does on one row of their Inbox. */
function actOf(r: DeskRow): ScheduleMove['act'] {
  if (r.lane === 'start') return 'start';
  if (r.form === 'record' || r.form === 'batch' || r.form === 'conflict') return 'rule';
  if (r.form === 'approval') return 'apply';
  if (r.form === 'question') return 'answer';
  return r.lane === 'approve' ? 'approve' : 'review';
}

/** Every gate that waits on the reader, by the one queue their Inbox shows (VAN-5044 point 3), and every builder that looks stuck, each with its act. A space's own schedule names only the asks on its items. */
async function movesOf(ctx: AppContext, p: Principal, programs: readonly ScheduleProgram[], spaces: readonly string[], person: boolean): Promise<ScheduleMove[]> {
  const [{ desk, mine }, all] = await Promise.all([deskOf(ctx, p, (s) => s), spacesOf(ctx.dbRead, p.orgId)]);
  const slugs = new Set(spaces.flatMap((id) => all.byId.get(id)?.slug ?? []));
  const here = (r: DeskRow): boolean => ITEM_FORMS.has(r.form) && slugs.has(decodeURIComponent(/^\/w\/([^/]+)\//.exec(r.keyHref)?.[1] ?? ''));
  const out: ScheduleMove[] = desk.rows
    .filter((r) => r.lane !== 'check' && (here(r) || (person && isAsk(r.lane))))
    .map((r) => {
      const act = actOf(r);
      return { act, key: r.key, title: r.title, url: r.keyHref.startsWith('/w/') ? r.keyHref : r.href, says: act === 'rule' ? 'it waits on your ruling' : (mine.waiting.why[r.key]?.join(', ') ?? r.what) };
    });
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

/** The open plans that hold each item's open work at any depth, by the item's key: running ones first, then drafts, each by key. */
function plansUnder(rows: readonly WorkRow[]): Map<string, HoldingPlan[]> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const found = new Map<string, Map<string, HoldingPlan>>();
  for (const r of rows) {
    if (!r.inPlan) continue;
    const seen = new Set<string>();
    for (let up = r.parent_id ? byId.get(r.parent_id) : undefined; up && !seen.has(up.id); up = up.parent_id ? byId.get(up.parent_id) : undefined) {
      seen.add(up.id);
      (found.get(up.key) ?? found.set(up.key, new Map()).get(up.key)!).set(r.inPlan.key, r.inPlan);
    }
  }
  return new Map([...found].map(([key, plans]) => [key, [...plans.values()].sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running') || a.key.localeCompare(b.key))]));
}
