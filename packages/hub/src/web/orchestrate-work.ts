/**
 * Reads the rows Orchestrate's Work and Map draw (orchestrate-work-model.ts):
 * the open work of the places in view (tracking/open-rows.ts), what of it
 * waits on the reader, by the one rule of their Inbox (VAN-5044 point 3),
 * the builds that answer each request, and beside each epic when something
 * in it last shipped and its snags. Every open row comes along whatever the
 * filter, so the page narrows them at a press; what the filter found that
 * is no open row is read apart (orchestrate-found.ts). Over much open work
 * a page's first open reads every row as an outline, to count and order it,
 * and the words of only the rows it sends (orchestrate-rest.ts).
 */
import { cardGroup, startingWords } from '@vantage/layout/groups';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { deskOf } from '../desk/held.ts';
import { ITEM_FORMS, type DeskRow } from '../desk/queue.ts';
import { isAsk } from '../desk/words.ts';
import { askedCounts } from '../tracking/asker-read.ts';
import { builderTakes } from '../tracking/go.ts';
import { kindsIn, rootOf, type KindRow } from '../tracking/kinds.ts';
import { openCounts, openFirst, openRows, wordsOf, type Roots, type OutlineRow, type RowWords } from '../tracking/open-rows.ts';
import { streamsOf } from '../tracking/schedule-plan.ts';
import { pressIn } from '../tracking/start-asks.ts';
import { startingAny } from '../tracking/starting.ts';
import { startedAny } from '../tracking/started.ts';
import { queueFacts, type QueueFact } from '../tracking/request-queue.ts';
import { startedText, type Started } from './go-words.ts';
import type { SchedulePlace } from '../tracking/schedule.ts';
import { TOP_DAYS } from '../friction/tops.ts';
import { SIZE_SAMPLE } from '../tracking/size-scale.ts';
import { sizeTimesIn } from '../tracking/sizes.ts';
import { agentTitle } from '../auth/agent-shown.ts';
import { agentsShown } from '../auth/agents-shown.ts';
import { addDays, dueDay } from '../tracking/due.ts';
import { people, spaces as spacesOf, teams } from '../shared/facts.ts';
import { mapPlaces } from '../tracking/scope-map.ts';
import { factsOf } from '../widgets/applies.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { isMine } from './library.ts';
import { calendarDay, dayOf } from '../day.ts';
import { itemHref } from './item-href.ts';
import { bulkBar } from './work-bulk.ts';
import { APART_ALL, APART_ROWS, foundBy, heldIn } from './orchestrate-found.ts';
import { going } from '../tracking/start-beyond.ts';
import { startsIn } from './orchestrate-starts.ts';
import { machinesIn } from '../tracking/zoom-read.ts';
import { plansNamed } from './orchestrate-plans.ts';
import { OPEN } from './orchestrate-filter.ts';
import { REST_FROM, restOf } from './orchestrate-rest.ts';
import { OUTLINED, WIDE, type Shape } from './worklist-model.ts';
import { siteOf, sitesOf, wideOf } from './worklist-facts.ts';
import { REVIEW, type CountedRow, type OrchestrateWork, type TimeLeft, type WorkEpic, type WorkRow } from './orchestrate-work-model.ts';

/** Snags since the first day the map adds up: each item's own, and each epic's with everything under it. */
async function snagsOf(ctx: AppContext, orgId: string, spaces: readonly string[]): Promise<{ readonly own: ReadonlyMap<string, number>; readonly under: ReadonlyMap<string, number> }> {
  const rows = await ctx.dbRead.query<{ key: string; above: string[]; n: number }>(
    `select i.key, array(select u.key from item_above a join item_rows u on u.id = a.above_id where a.item_id = i.id) as above, s.n
       from (select t.item_id, sum(t.n)::int as n from top_days t where t.org_id = $1 and t.day >= $2 group by 1) s
       join items i on i.id = s.item_id where i.workspace_id = any($3::text[])`,
    [orgId, dayOf(Date.now() - (TOP_DAYS - 1) * 86_400_000), [...spaces]],
  );
  const own = new Map(rows.map((r) => [r.key, r.n]));
  const under = new Map<string, number>();
  for (const r of rows) for (const k of [r.key, ...r.above]) under.set(k, (under.get(k) ?? 0) + r.n);
  return { own, under };
}

/** When something under each epic last shipped, by the epic's key. */
async function shippedAt(ctx: AppContext, epics: readonly OutlineRow[]): Promise<Map<string, number>> {
  if (!epics.length) return new Map();
  const rows = await ctx.dbRead.query<{ id: string; at: Date }>(
    `select a.above_id as id, max(i.state_since) as at from item_above a join item_rows i on i.id = a.item_id where a.above_id = any($1::text[]) and i.class = 'done' group by 1`,
    [epics.map((e) => e.id)],
  );
  const keyOf = new Map(epics.map((e) => [e.id, e.key]));
  const today = Date.parse(dayOf());
  return new Map(rows.map((r) => [keyOf.get(r.id)!, Math.max(0, Math.round((today - Date.parse(dayOf(new Date(r.at)))) / 86_400_000))]));
}

/** The builds that answer each request, by its id: the items its proof names and the ones that came from it (VAN-3155). */
async function builtBy(ctx: AppContext, requests: readonly OutlineRow[]): Promise<Map<string, string[]>> {
  if (!requests.length) return new Map();
  const rows = await ctx.dbRead.query<{ request: string; keys: string[] }>(
    `select x.request, array_agg(distinct i.key order by i.key) as keys
       from (select l.item_id as request, l.target as build from item_links l where l.rel = 'proof' and l.item_id = any($1::text[])
             union select l.target, l.item_id from item_links l where l.rel = 'came-from' and l.target = any($1::text[])) x
       join items i on i.id = x.build group by 1`,
    [requests.map((r) => r.id)],
  );
  return new Map(rows.map((r) => [r.request, r.keys]));
}

/** Everyone the rows may name, by id: each name, and the address a filter names them by. */
async function namesOf(ctx: AppContext, orgId: string): Promise<(id: string | null) => { readonly name: string; readonly address: string } | undefined> {
  const { byId } = await people(ctx.dbRead, orgId);
  return (id) => {
    const u = id ? byId.get(id) : undefined;
    return u?.email ? { name: u.displayName?.trim() || u.email, address: u.email } : undefined;
  };
}

/** Minutes of agent time a finished item of each kind and size took, where enough of them were timed. */
async function minutesOf(ctx: AppContext, p: Principal, kinds: readonly KindRow[]): Promise<Record<string, Record<string, number>>> {
  const sizes = await sizeTimesIn(ctx, p, kinds);
  return Object.fromEntries(kinds.map((k) => [k.address, Object.fromEntries((sizes.get(k.id) ?? []).flatMap((s) => (s.time && s.time.timed >= SIZE_SAMPLE ? [[s.size, Math.max(1, Math.round(s.time.median / 60))]] : [])))]));
}

/** What a request's row says of its place in the queue. */
function queuedAs(q: QueueFact | undefined): Pick<WorkRow, 'askers' | 'turn' | 'left' | 'look'> {
  if (!q) return {};
  const t = q.target;
  const left: TimeLeft | undefined = t
    ? { says: t.left, what: t.what === 'answer' ? 'First answer' : 'Resolve', ...(t.due ? { due: Date.parse(t.due) } : {}), ...(t.late ? { late: true as const } : {}) }
    : q.likely ? { says: `likely ${calendarDay(q.likely, dayOf())}`, what: 'The work it became' } : undefined;
  return { turn: q.turn, ...(q.lane ? { askers: q.lane } : {}), ...(left ? { left } : {}), ...(q.look ? { look: q.look } : {}) };
}

export interface WorkAsk {
  /** A space's own Orchestrate lists only the asks in its places. */
  readonly person: boolean;
  /** Only what the reader owns, holds, or is asked: a person who leads no program and has no agent. */
  readonly yours?: boolean;
  readonly query?: string;
  /** Each plan's day comes along: the map colors by it. */
  readonly days?: boolean;
  /** What the page is narrowed to, and whether it draws the list: over much open work only its first rows come, and the rest as counts. Without it every row does. */
  readonly first?: { readonly view?: string; readonly program?: string; readonly shape?: Shape };
  /** A space's own list holds its people's tasks and risks too. */
  readonly roots?: Roots;
  /** Everything the filter found, past the first screens of what is no open row. */
  readonly all?: boolean;
}

/** The place a thing falls in, by id. */
const laneIn = (places: readonly SchedulePlace[]) => (workspace: string, scope: string | null): string | undefined => places.find((x) => x.workspaces.includes(workspace) && (!x.holds || x.holds(workspace, scope)))?.id;

interface Leaves {
  readonly leaves: readonly { readonly i: OutlineRow; readonly lane: string; readonly epic?: string }[];
  readonly tops: ReadonlyMap<string, { readonly i: OutlineRow; readonly lane: string }>;
  /** The epic each item is under, an item with open parts of its own too. */
  readonly epicOf: ReadonlyMap<string, string>;
}

/** What counts as one open item: a leaf, which no open part in view sits under, whatever place the part is in. Its epic is the outermost open item above it, in any place in view: an epic may span programs (VAN-3211). */
function leavesOf(places: readonly SchedulePlace[], items: readonly OutlineRow[]): Leaves {
  const laneOf = laneIn(places);
  const own = items.flatMap((i) => {
    const lane = laneOf(i.workspace_id, i.scope);
    return lane ? [{ i, lane }] : [];
  });
  const byKey = new Map(own.map((x) => [x.i.key, x]));
  const stream = streamsOf(own.map(({ i }) => ({ id: i.id, key: i.key, ...(i.parent_id ? { parentId: i.parent_id } : {}) })));
  const parents = new Set(own.flatMap(({ i }) => i.parent_id ?? []));
  const epicOf = new Map([...stream].flatMap(([key, top]) => (top ? [[key, top] as const] : [])));
  const tops = new Map([...new Set(epicOf.values())].map((top) => [top, byKey.get(top)!]));
  const leaves = own.flatMap(({ i, lane }) => {
    const epic = epicOf.get(i.key);
    return parents.has(i.id) ? [] : [{ i, lane, ...(epic ? { epic } : {}) }];
  });
  return { leaves, tops, epicOf };
}

/** Whether a person reads their own work alone: they lead no program and have no agent (VAN-5044 point 4). */
export const readsYours = (applies: { readonly programs: boolean; readonly agents: boolean }): boolean => !applies.programs && !applies.agents;

/** How much open work a person's own List holds, by the count its groups add up to; `desk` is their Inbox, which the page that asks has read. */
export async function openWork(ctx: AppContext, p: Principal, workspaces: readonly AccessibleWorkspace[], desk: { readonly rows: readonly DeskRow[] }): Promise<number> {
  const own = workspaces.find((w) => isMine(w, p.userId));
  if (!own) return 0;
  const [{ places }, applies] = await Promise.all([mapPlaces(ctx, p, own.slug, 'mine'), factsOf(ctx, p)]);
  const asked = readsYours(applies) ? desk.rows.filter((r) => isAsk(r.lane) && ITEM_FORMS.has(r.form)).map((r) => r.key) : undefined;
  const laneOf = laneIn(places);
  let n = 0;
  for (const c of await openCounts(ctx, p, spacesIn(places), asked)) {
    // An open part in any place in view makes the item no leaf, as leavesOf reads it.
    if (laneOf(c.workspace_id, c.scope) && !c.parts?.some((x) => laneOf(x.workspace, x.scope))) n += c.n;
  }
  return n;
}

const spacesIn = (places: readonly SchedulePlace[]): string[] => [...new Set(places.flatMap((x) => x.workspaces))].sort();

/** The rows, the epics, and the one count of what waits on the reader. */
export async function workOf(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], ask: WorkAsk): Promise<OrchestrateWork> {
  const spaces = spacesIn(places);
  const roots = ask.roots ?? 'work';
  // Everything that can be asked before the rows are known goes with them, in one trip.
  const [first, { desk, mine }, { kinds, minutes }, held, snags, startedBy, startingBy, machines, press, begun, wanted] = await Promise.all([
    ask.first ? openFirst(ctx, p, spaces, REST_FROM, roots) : openRows(ctx, p, spaces, roots).then((whole) => ({ rows: whole, whole })),
    deskOf(ctx, p, (s) => s),
    kindsIn(ctx.dbRead, p.orgId, spaces).then(async (all) => ({ kinds: all, minutes: await minutesOf(ctx, p, all) })),
    spacesOf(ctx.dbRead, p.orgId),
    snagsOf(ctx, p.orgId, spaces),
    startedAny(ctx, p),
    startingAny(ctx, ctx.dbRead, p.orgId),
    machinesIn(ctx, p, spaces),
    pressIn(ctx, p, spaces),
    going(ctx.dbRead, p.orgId),
    askedCounts(ctx.dbRead, p.orgId, spaces),
  ]);
  const items: readonly OutlineRow[] = first.rows;
  const asks = desk.rows.filter((r) => isAsk(r.lane));
  const askBy = new Map(asks.flatMap((r, i) => (ITEM_FORMS.has(r.form) ? [[r.key, { row: r, rank: i }] as const] : [])));
  const yours = new Set(askBy.keys());
  const freed = new Set(desk.rows.filter((r) => r.form === 'freed').map((r) => r.key));
  const stopped = new Set(mine.stopped.rows.map((r) => r.key));
  const today = dayOf();
  const soon = addDays(today, ctx.config.DUE_SOON_DAYS);
  const byKind = new Map(kinds.map((k) => [k.id, k]));

  const laneOf = laneIn(places);
  const { leaves, tops, epicOf } = leavesOf(places, ask.yours ? items.filter((i) => i.mine || yours.has(i.key)) : items);
  const isRequest = (i: OutlineRow): boolean => rootOf(byKind.get(i.kind_id)?.definition ?? {}) === 'request';
  /** The builds of some requests; a page with every row in hand reads them now, and one over many rows only for those it sends. */
  const builds = (of: readonly OutlineRow[]) => builtBy(ctx, of.filter(isRequest));
  const [builtNow, person, grouped, starts, shipped, queue] = await Promise.all([
    first.whole ? builds(leaves.map(({ i }) => i)) : undefined,
    namesOf(ctx, p.orgId),
    teams(ctx.dbRead, p.orgId),
    startingBy(leaves.filter(({ i }) => !i.claim_run && !i.held && !i.asked).map(({ i }) => i.id)),
    shippedAt(ctx, [...tops.values()].map((t) => t.i)),
    queueFacts(ctx.dbRead, p.orgId, leaves.flatMap(({ i }) => (isRequest(i) ? [i.id] : []))),
  ]);

  /** Each row as it is counted and ordered, with what its words are written from. */
  const counted = leaves.map(({ i, lane, epic }) => {
    const kind = byKind.get(i.kind_id);
    const state = kind?.definition.states.find((s) => s.id === i.state);
    const starting = starts.get(i.id)?.starting;
    const waits = i.waits ?? [];
    const group = cardGroup({ key: i.key, waitsOn: waits, ...(starting ? { starting } : {}), ...(i.held || i.claim_run ? { held: true as const } : {}), ...(i.asked ? { says: ['asks a question'] } : {}) }, yours);
    const aside = state?.aside === true && group !== 'you';
    const own = snags.own.get(i.key);
    const row: CountedRow = {
      key: i.key,
      lane,
      ...(kind ? { kind: kind.address } : {}),
      ...(epic ? { epic } : {}),
      state: aside ? 'aside' : group,
      ready: i.ready,
      ...(i.type ? { type: i.type } : {}),
      ...(i.ref ? { ref: i.ref } : {}),
      ...(person(i.asker) ? { asker: person(i.asker)!.name } : {}),
      ...(wanted.has(i.id) ? { asked: wanted.get(i.id)! } : {}),
      ...(i.holds ? { holds: true as const } : {}),
      ...(freed.has(i.key) && !starting ? { freed: true as const } : {}),
      ...(i.frees ? { frees: i.frees } : {}),
      created: dayOf(i.created_at),
      changed: Math.floor(+i.updated_at / 1000),
      ...(isRequest(i) ? { request: true as const } : {}),
      ...queuedAs(queue.get(i.id)),
      ...(builderTakes(rootOf(kind?.definition ?? {})) ? {} : { byHand: true as const }),
      ...(starting || i.class === 'in-progress' ? { started: true as const } : {}),
      ...(i.plan ? { plan: i.plan } : {}),
      ...(waits.length ? { waits } : {}),
      ...(own ? { snags: own } : {}),
    };
    return { i, row, group, aside, starting, says: state?.text };
  });
  type Counted = (typeof counted)[number];
  /** Whether the reader may start work in a space, or ask for it: its owner may ask in one they only read. */
  const starter = (i: OutlineRow): Pick<WorkRow, 'yes' | 'reads'> => {
    const at = press.get(i.workspace_id);
    return { ...(at && (!at.reads || i.mine) ? { yes: at.who } : {}), ...(at?.reads ? { reads: true as const } : {}) };
  };
  /** A counted row as the page draws it. */
  const drawnOf = ({ i, row, group, aside, starting, says: stateText }: Counted, w: RowWords, built: readonly string[] | undefined, go: Started | undefined): WorkRow => {
    const a = askBy.get(i.key);
    const says = aside ? (w.until && w.until !== 'owner' ? `Back ${/^\d{4}-/.test(w.until) ? `on ${calendarDay(w.until, dayOf())}` : `when ${w.until} is done`}` : undefined) : starting ? startingWords(starting) : group === 'ready' && i.state === 'shaping' ? (stateText ?? 'Shaping') : group === 'waiting' && !row.waits ? 'waits on an answer' : undefined;
    const frees = Math.max(i.frees, a?.row.weight.frees ?? 0);
    const owner = w.owner_kind === 'team' ? grouped.byId.get(w.owner_id ?? '')?.name : person(w.owner_id)?.name;
    const holder = w.agent ? agentTitle(agents({ agent: w.agent, run: w.agent_run }), p.userId, (x) => person(x.id ?? null)?.name ?? x.name) : person(w.holder)?.name;
    const dueOn = w.placed ? dueDay(w.placed) : undefined;
    const site = w.placed ? siteOf(w.placed) : undefined;
    return {
      ...row,
      title: w.title,
      ...(w.short ? { short: w.short } : {}),
      href: itemHref(i.workspace, i.key),
      ...(w.priority ? { priority: w.priority } : {}),
      ...(w.tags.length ? { tags: w.tags } : {}),
      ...(owner ? { owner } : {}),
      ...(w.owner_kind === 'user' && w.owner_id === p.userId ? { owns: true as const } : {}),
      ...(holder ? { holder } : {}),
      ...(site ? { site } : {}),
      ...(w.since ? { since: dayOf(new Date(w.since)) } : {}),
      ...(dueOn ? { dueOn } : {}),
      ...(aside && w.back ? { back: w.back } : {}),
      ...(built ? { built } : {}),
      ...(go ? { go: startedText(go) } : {}),
      ...(says ? { says } : {}),
      ...(w.size ? { size: w.size } : {}),
      ...(w.horizon ? { horizon: w.horizon } : {}),
      ...(frees ? { frees } : {}),
      ...(a ? { ask: a.row.lane, rank: a.rank } : {}),
      moved: dayOf(i.updated_at),
      ...(stopped.has(i.key) ? { stopped: true as const } : {}),
      ...(dueOn && dueOn <= soon ? { due: dueOn < today ? ('late' as const) : ('soon' as const) } : {}),
      ...(i.class === 'in-progress' && !i.claim_run && REVIEW.test(i.state) ? { review: true as const } : {}),
      ...starter(i),
    };
  };

  // An ask that is no leaf drawn (a ruling, an approval, an epic's question) is a row of its own, so the List holds every ask the Inbox counts.
  const drawn = new Set(counted.map((c) => c.i.key));
  const offRow = (r: DeskRow, rank: number): WorkRow[] => {
    if (ITEM_FORMS.has(r.form) && drawn.has(r.key)) return [];
    const slug = /^\/w\/([^/?#]+)/.exec(r.keyHref)?.[1] ?? /^\/w\/([^/?#]+)/.exec(r.href)?.[1];
    const space = slug ? held.bySlug.get(decodeURIComponent(slug)) : undefined;
    const top = tops.get(r.key) ?? tops.get(epicOf.get(r.key) ?? '');
    const lane = top?.lane ?? (space ? laneOf(space.id, space.scope) : undefined);
    if (!lane && !ask.person) return [];
    // A challenge's key is a search, so its row opens the challenge.
    const href = r.keyHref.startsWith('/?') ? r.href : r.keyHref;
    return [{ key: r.key, title: r.title, href, ...(lane ? { lane } : {}), ...(top ? { epic: top.i.key } : {}), state: 'you', ...(r.weight.frees ? { frees: r.weight.frees } : {}), ask: r.lane, rank, ...(r.started ? { go: r.started } : {}), ...(r.at ? { moved: r.at.slice(0, 10) } : {}), off: true }];
  };
  const off = asks.flatMap(offRow);
  const all: CountedRow[] = [...counted.map((c) => c.row), ...off];
  const query = ask.query ?? OPEN;
  const found = query === OPEN ? undefined : await foundBy(ctx, p, { spaces, query, drawn: new Set(all.map((r) => r.key)), tops: new Set(tops.keys()), kinds: byKind, laneOf, today, roots, most: ask.all ? APART_ALL : APART_ROWS });
  const inView = new Set([...all.filter((r) => !r.off).map((r) => r.key), ...tops.keys()]);
  const under = Object.fromEntries(all.flatMap((r) => r.waits ?? []).flatMap((k) => (inView.has(k) || !epicOf.has(k) ? [] : [[k, epicOf.get(k)!]])));
  const used = new Set([...all, ...(found?.extra ?? [])].flatMap((r) => r.kind ?? []));
  const drawnKinds = kinds.filter((k) => used.has(k.address));
  // Two reads of the same work have the same mark, so a page never asks again for rows it holds.
  const stamp = (): string => `${items.length}.${items.reduce((t, i) => Math.max(t, +i.updated_at), 0)}`;
  const { shape, ...narrow } = ask.first ?? {};
  const opened = ask.first && all.length > REST_FROM ? restOf(all, { ...narrow, query, ...(shape && OUTLINED(shape) ? { shape } : {}) }, found?.keys ? new Set(found.keys) : undefined, today, stamp()) : { rows: all };
  const sent = new Set(opened.rows);
  const drawing = counted.filter((c) => sent.has(c.row));
  const [words, built, plans, order] = await Promise.all([
    first.whole ? new Map(first.whole.map((w) => [w.id, w])) : wordsOf(ctx, p, [...drawing.map((c) => c.i.id), ...[...tops.values()].map((t) => t.i.id)]),
    builtNow ?? builds(drawing.map((c) => c.i)),
    plansNamed(ctx, p, [...new Set([...all, ...(found?.extra ?? [])].flatMap((r) => r.plan ?? []))], ask.days === true),
    ask.yours ? undefined : startsIn(ctx, p, { items, counted, tops, kinds: byKind, gos: begun }),
  ]);
  const gos = startedBy(drawing.map((c) => c.i.key));
  const shown = drawing.flatMap((c) => words.get(c.i.id) ?? []);
  const wide = WIDE.filter((c) => shape?.cols.includes(c));
  const [agents, { sites, everything }, far] = await Promise.all([
    agentsShown(ctx.dbRead, p.orgId, shown.filter((w) => w.agent).map((w) => ({ agent: w.agent, run: w.agent_run }))),
    // A space says how much it holds, so its places are read for all of that and not for the rows alone.
    (roots === 'listed' ? heldIn(ctx, p, spaces, roots) : Promise.resolve(undefined)).then(async (all) => ({ everything: all?.n, sites: await sitesOf(ctx, p, all?.named ?? shown.flatMap((w) => (w.placed ? [w.placed] : []))) })),
    wide.length ? wideOf(ctx, p, [...drawing.map((c) => c.i.key), ...(found?.extra ?? []).map((r) => r.key)], wide) : undefined,
  ]);
  const named = [...counted.map((c) => c.i.asker), ...shown.flatMap((w) => [w.holder, w.owner_kind === 'user' ? w.owner_id : null])].flatMap((id) => person(id) ?? []);
  // An item that went between the two reads has no words, and is not drawn.
  const rows: WorkRow[] = [
    ...drawing.flatMap((c) => {
      const w = words.get(c.i.id);
      return w ? [drawnOf(c, w, built.get(c.i.id), gos.get(c.i.key))] : [];
    }),
    ...off,
  ];
  const epics: WorkEpic[] = [...tops.values()].flatMap(({ i, lane }) => {
    const w = words.get(i.id);
    if (!w) return [];
    const age = shipped.get(i.key);
    const n = snags.under.get(i.key);
    return [{ key: i.key, name: w.short ?? w.title, title: w.title, href: itemHref(i.workspace, i.key), lane, ...(age === undefined ? {} : { age }), ...(n ? { snags: n } : {}), ...starter(i) }];
  });
  return {
    ...opened,
    rows,
    epics,
    ...(order ?? {}),
    ...(Object.keys(under).length ? { under } : {}),
    kinds: Object.fromEntries(drawnKinds.map((k) => { const { states, labels, numeric, types } = bulkBar(k); return [k.address, { name: k.name, states, labels, numeric, ...(types ? { types } : {}) }]; })),
    asks: ask.person ? desk.counts.all : all.filter((r) => r.state === 'you').length,
    days: TOP_DAYS,
    ...(ask.yours ? { yours: true as const } : {}),
    filter: { query, ...(found ?? {}) },
    plans,
    askers: Object.fromEntries(named.map((a) => [a.name, a.address])),
    ...(person(p.userId) ? { me: person(p.userId)!.name } : {}),
    sites,
    ...(far ? { wide: far } : {}),
    ...(everything === undefined ? {} : { everything }),
    minutes: Object.fromEntries(drawnKinds.map((k) => [k.address, minutes[k.address] ?? {}])),
    machines,
  };
}
