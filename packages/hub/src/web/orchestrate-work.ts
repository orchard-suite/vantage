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
import { kindsIn, rootOf, type KindRow } from '../tracking/kinds.ts';
import { openCounts, openFirst, openRows, wordsOf, type OutlineRow, type RowWords } from '../tracking/open-rows.ts';
import { streamsOf } from '../tracking/schedule-plan.ts';
import { pressIn } from '../tracking/start-asks.ts';
import { startingAny } from '../tracking/starting.ts';
import { startedAny } from '../tracking/started.ts';
import { startedText, type Started } from './go-words.ts';
import type { SchedulePlace } from '../tracking/schedule.ts';
import { TOP_DAYS } from '../friction/tops.ts';
import { sizeTimesIn, SIZE_SAMPLE } from '../tracking/sizes.ts';
import { people, spaces as spacesOf } from '../shared/facts.ts';
import { mapPlaces } from '../tracking/scope-map.ts';
import { factsOf } from '../widgets/applies.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { isMine } from './library.ts';
import { calendarDay, dayOf } from '../day.ts';
import { itemHref } from './item-href.ts';
import { bulkBar } from './work-bulk.ts';
import { foundBy } from './orchestrate-found.ts';
import { going } from '../tracking/start-beyond.ts';
import { startsIn } from './orchestrate-starts.ts';
import { machinesIn } from '../tracking/zoom-read.ts';
import { plansNamed } from './orchestrate-plans.ts';
import { OPEN } from './orchestrate-filter.ts';
import { REST_FROM, restOf } from './orchestrate-rest.ts';
import { REVIEW, type CountedRow, type OrchestrateWork, type WorkEpic, type WorkRow } from './orchestrate-work-model.ts';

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

/** Who asked for some of the rows: each name, and the address a filter names them by. */
async function askersOf(ctx: AppContext, orgId: string, ids: ReadonlySet<string>): Promise<Map<string, { readonly name: string; readonly address: string }>> {
  const { byId } = await people(ctx.dbRead, orgId);
  return new Map([...ids].flatMap((id) => {
    const u = byId.get(id);
    return u?.email ? [[id, { name: u.displayName?.trim() || u.email, address: u.email }] as const] : [];
  }));
}

/** Minutes of agent time a finished item of each kind and size took, where enough of them were timed. */
async function minutesOf(ctx: AppContext, p: Principal, kinds: readonly KindRow[]): Promise<Record<string, Record<string, number>>> {
  const sizes = await sizeTimesIn(ctx, p, kinds);
  return Object.fromEntries(kinds.map((k) => [k.address, Object.fromEntries((sizes.get(k.id) ?? []).flatMap((s) => (s.time && s.time.timed >= SIZE_SAMPLE ? [[s.size, Math.max(1, Math.round(s.time.median / 60))]] : [])))]));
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
  readonly first?: { readonly view?: string; readonly program?: string; readonly list: boolean };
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
  // Everything that can be asked before the rows are known goes with them, in one trip.
  const [first, { desk, mine }, { kinds, minutes }, held, snags, startedBy, startingBy, machines, press, begun] = await Promise.all([
    ask.first ? openFirst(ctx, p, spaces, REST_FROM) : openRows(ctx, p, spaces).then((whole) => ({ rows: whole, whole })),
    deskOf(ctx, p, (s) => s),
    kindsIn(ctx.dbRead, p.orgId, spaces).then(async (all) => ({ kinds: all, minutes: await minutesOf(ctx, p, all) })),
    spacesOf(ctx.dbRead, p.orgId),
    snagsOf(ctx, p.orgId, spaces),
    startedAny(ctx, p),
    startingAny(ctx, ctx.dbRead, p.orgId),
    machinesIn(ctx, p, spaces),
    pressIn(ctx, p, spaces),
    going(ctx.dbRead, p.orgId),
  ]);
  const items: readonly OutlineRow[] = first.rows;
  const asks = desk.rows.filter((r) => isAsk(r.lane));
  const askBy = new Map(asks.flatMap((r, i) => (ITEM_FORMS.has(r.form) ? [[r.key, { row: r, rank: i }] as const] : [])));
  const yours = new Set(askBy.keys());
  const freed = new Set(desk.rows.filter((r) => r.form === 'freed').map((r) => r.key));
  const stopped = new Set(mine.stopped.rows.map((r) => r.key));
  const due = new Map(mine.due.rows.map((r) => [r.key, r.due?.overdue ? ('late' as const) : ('soon' as const)]));
  const byKind = new Map(kinds.map((k) => [k.id, k]));

  const laneOf = laneIn(places);
  const { leaves, tops, epicOf } = leavesOf(places, ask.yours ? items.filter((i) => i.mine || yours.has(i.key)) : items);
  const isRequest = (i: OutlineRow): boolean => rootOf(byKind.get(i.kind_id)?.definition ?? {}) === 'request';
  /** The builds of some requests; a page with every row in hand reads them now, and one over many rows only for those it sends. */
  const builds = (of: readonly OutlineRow[]) => builtBy(ctx, of.filter(isRequest));
  const [builtNow, askers, starts, shipped] = await Promise.all([
    first.whole ? builds(leaves.map(({ i }) => i)) : undefined,
    askersOf(ctx, p.orgId, new Set(leaves.flatMap(({ i }) => i.asker ?? []))),
    startingBy(leaves.filter(({ i }) => !i.claim_run && !i.held && !i.asked).map(({ i }) => i.id)),
    shippedAt(ctx, [...tops.values()].map((t) => t.i)),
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
      ...(i.ref ? { ref: i.ref } : {}),
      created: dayOf(i.created_at),
      ...(isRequest(i) ? { request: true as const } : {}),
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
    return {
      ...row,
      title: w.title,
      ...(w.short ? { short: w.short } : {}),
      href: itemHref(i.workspace, i.key),
      ready: w.ready,
      ...(w.type ? { type: w.type } : {}),
      ...(w.priority ? { priority: w.priority } : {}),
      ...(w.tags.length ? { tags: w.tags } : {}),
      ...(i.asker && askers.has(i.asker) ? { asker: askers.get(i.asker)!.name } : {}),
      ...(aside && w.back ? { back: w.back } : {}),
      ...(built ? { built } : {}),
      ...(go ? { go: startedText(go) } : {}),
      ...(says ? { says } : {}),
      ...(w.size ? { size: w.size } : {}),
      ...(w.horizon ? { horizon: w.horizon } : {}),
      ...(frees ? { frees } : {}),
      ...(a ? { ask: a.row.lane, rank: a.rank } : {}),
      moved: dayOf(i.updated_at),
      ...(freed.has(i.key) && !starting ? { freed: true as const } : {}),
      ...(stopped.has(i.key) ? { stopped: true as const } : {}),
      ...(due.has(i.key) ? { due: due.get(i.key)! } : {}),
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
  const found = query === OPEN ? undefined : await foundBy(ctx, p, { spaces, query, drawn: new Set(all.map((r) => r.key)), tops: new Set(tops.keys()), kinds: byKind, laneOf, today: dayOf() });
  const named = new Set([...all.filter((r) => !r.off).map((r) => r.key), ...tops.keys()]);
  const under = Object.fromEntries(all.flatMap((r) => r.waits ?? []).flatMap((k) => (named.has(k) || !epicOf.has(k) ? [] : [[k, epicOf.get(k)!]])));
  const used = new Set([...all, ...(found?.extra ?? [])].flatMap((r) => r.kind ?? []));
  const drawnKinds = kinds.filter((k) => used.has(k.address));
  // Two reads of the same work have the same mark, so a page never asks again for rows it holds.
  const stamp = (): string => `${items.length}.${items.reduce((t, i) => Math.max(t, +i.updated_at), 0)}`;
  const opened = ask.first && all.length > REST_FROM ? restOf(all, { ...ask.first, query }, found?.keys ? new Set(found.keys) : undefined, dayOf(), stamp()) : { rows: all };
  const sent = new Set(opened.rows);
  const drawing = counted.filter((c) => sent.has(c.row));
  const [words, built, plans, order] = await Promise.all([
    first.whole ? new Map(first.whole.map((w) => [w.id, w])) : wordsOf(ctx, p, [...drawing.map((c) => c.i.id), ...[...tops.values()].map((t) => t.i.id)]),
    builtNow ?? builds(drawing.map((c) => c.i)),
    plansNamed(ctx, p, [...new Set([...all, ...(found?.extra ?? [])].flatMap((r) => r.plan ?? []))], ask.days === true),
    ask.yours ? undefined : startsIn(ctx, p, { items, counted, tops, kinds: byKind, gos: begun }),
  ]);
  const gos = startedBy(drawing.map((c) => c.i.key));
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
    kinds: Object.fromEntries(drawnKinds.map((k) => { const { states, labels, numeric, types } = bulkBar(k); return [k.address, { states, labels, numeric, ...(types ? { types } : {}) }]; })),
    asks: ask.person ? desk.counts.all : all.filter((r) => r.state === 'you').length,
    days: TOP_DAYS,
    ...(ask.yours ? { yours: true as const } : {}),
    filter: { query, ...(found ?? {}) },
    plans,
    askers: Object.fromEntries([...askers.values()].map((a) => [a.name, a.address])),
    minutes: Object.fromEntries(drawnKinds.map((k) => [k.address, minutes[k.address] ?? {}])),
    machines,
  };
}
