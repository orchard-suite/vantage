/**
 * Reads the rows Orchestrate's map and List draw (orchestrate-work-model.ts):
 * the open work of the places in view (tracking/open-rows.ts), what of it
 * waits on the reader, by the one rule of their Inbox (VAN-5044 point 3),
 * and beside each epic when something in it last shipped and its snags.
 * It never reads the schedule: the List opens on this alone.
 */
import { cardGroup, startingWords } from '@vantage/layout/groups';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { deskOf } from '../desk/held.ts';
import { ITEM_FORMS, type DeskRow } from '../desk/queue.ts';
import { isAsk } from '../desk/words.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { openCounts, openRows, type OpenRow } from '../tracking/open-rows.ts';
import { streamsOf } from '../tracking/schedule-plan.ts';
import { startingOf } from '../tracking/starting.ts';
import type { SchedulePlace } from '../tracking/schedule.ts';
import { TOP_DAYS } from '../friction/tops.ts';
import { reachOf } from '../tracking/access.ts';
import { itemWhere } from '../tracking/where.ts';
import { compileQuery } from '../tracking/query-compile.ts';
import { spaces as spacesOf } from '../shared/facts.ts';
import { mapPlaces } from '../tracking/scope-map.ts';
import { factsOf } from '../widgets/applies.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { isMine } from './library.ts';
import { dayOf } from '../day.ts';
import { itemHref } from './item-href.ts';
import { bulkBar } from './work-bulk.ts';
import { REVIEW, tileOf, whenId, type OrchestrateWork, type WorkEpic, type WorkRow, type WorkSum } from './orchestrate-work-model.ts';

/** The keys a query keeps of the places' items, or the words of what is wrong with it. */
async function foundBy(ctx: AppContext, p: Principal, spaces: readonly string[], query: string): Promise<{ readonly keys?: ReadonlySet<string>; readonly error?: string }> {
  try {
    const reach = await reachOf(ctx, p);
    const { find } = await compileQuery(ctx, p, reach, query);
    const { sort: _sort, limit: _limit, offset: _offset, countBy: _count, ...q } = find;
    const { where, params } = await itemWhere(ctx, p, { workspaces: [...spaces], not: [{ not: [q] }] }, reach);
    const rows = await ctx.dbRead.query<{ key: string }>(`select i.key from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where ${where.join(' and ')}`, params);
    return { keys: new Set(rows.map((r) => r.key)) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'That filter did not read.' };
  }
}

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
async function shippedAt(ctx: AppContext, epics: readonly OpenRow[]): Promise<Map<string, number>> {
  if (!epics.length) return new Map();
  const rows = await ctx.dbRead.query<{ id: string; at: Date }>(
    `select a.above_id as id, max(i.state_since) as at from item_above a join item_rows i on i.id = a.item_id where a.above_id = any($1::text[]) and i.class = 'done' group by 1`,
    [epics.map((e) => e.id)],
  );
  const keyOf = new Map(epics.map((e) => [e.id, e.key]));
  const today = Date.parse(dayOf());
  return new Map(rows.map((r) => [keyOf.get(r.id)!, Math.max(0, Math.round((today - Date.parse(dayOf(new Date(r.at)))) / 86_400_000))]));
}

export interface WorkAsk {
  /** A space's own Orchestrate lists only the asks in its places. */
  readonly person: boolean;
  /** Only what the reader owns, holds, or is asked: a person who leads no program and has no agent. */
  readonly yours?: boolean;
  readonly query?: string;
  /** Send rows only for what waits on the reader and what `keep` keeps, and count the rest by tile: the all zoom, and a zoom that draws one place. `sprints` are the open sprints By when names. */
  readonly outline?: { readonly keep: (r: WorkRow) => boolean; readonly sprints: Promise<ReadonlySet<string>>; /** Items a lineup names, by id: their rows come along, so the lineup can name them. */ readonly lined?: Promise<ReadonlySet<string>> };
}

/** The place a thing falls in, by id. */
const laneIn = (places: readonly SchedulePlace[]) => (workspace: string, scope: string | null): string | undefined => places.find((x) => x.workspaces.includes(workspace) && (!x.holds || x.holds(workspace, scope)))?.id;

interface Leaves {
  readonly leaves: readonly { readonly i: OpenRow; readonly lane: string; readonly epic?: string }[];
  readonly tops: ReadonlyMap<string, { readonly i: OpenRow; readonly lane: string }>;
  /** The epic each item is under, an item with open parts of its own too. */
  readonly epicOf: ReadonlyMap<string, string>;
}

/** What counts as one open item: a leaf, which no open part in view sits under, whatever place the part is in. Its epic is the outermost open item above it, in any place in view: an epic may span programs (VAN-3211). */
function leavesOf(places: readonly SchedulePlace[], items: readonly OpenRow[]): Leaves {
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

/** The rows an outline sends, the rest counted by tile, and every wait of one epic's open parts on another's. */
async function outlineOf(rows: readonly WorkRow[], o: NonNullable<WorkAsk['outline']>, epicIn: (key: string) => string | undefined, leaves: Leaves['leaves']): Promise<{ rows: WorkRow[]; sums: WorkSum[]; links: [string, string][] }> {
  const [open, ids] = await Promise.all([o.sprints, o.lined]);
  const lined = new Set(ids ? leaves.filter((l) => ids.has(l.i.id)).map((l) => l.i.key) : []);
  const sent: WorkRow[] = [];
  const sums = new Map<string, { tile: string; lane: string; n: Record<string, number>; snags: number }>();
  const links = new Map<string, [string, string]>();
  for (const r of rows) {
    for (const w of r.epic ? (r.waits ?? []) : []) {
      const to = epicIn(w);
      if (to && to !== r.epic) links.set(`${r.epic} ${to}`, [r.epic!, to]);
    }
    if (r.state === 'you' || r.off || !r.lane || lined.has(r.key) || o.keep(r)) {
      sent.push(r);
      continue;
    }
    const tile = tileOf(r);
    const at = `${whenId(r, (k) => open.has(k))} ${r.state}`;
    // An epic that spans programs is a tile in each.
    const id = `${r.lane}\n${tile}`;
    const sum = sums.get(id) ?? sums.set(id, { tile, lane: r.lane, n: {}, snags: 0 }).get(id)!;
    sum.n[at] = (sum.n[at] ?? 0) + 1;
    sum.snags += r.snags ?? 0;
  }
  return { rows: sent, sums: [...sums.values()].map(({ snags, ...s }) => (snags ? { ...s, snags } : s)), links: [...links.values()] };
}

/** The rows, the epics, and the one count of what waits on the reader. */
export async function workOf(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], ask: WorkAsk): Promise<OrchestrateWork> {
  const spaces = spacesIn(places);
  const [items, { desk, mine }, found, snags, kinds, held] = await Promise.all([
    openRows(ctx, p, spaces),
    deskOf(ctx, p, (s) => s),
    ask.query ? foundBy(ctx, p, spaces, ask.query) : undefined,
    snagsOf(ctx, p.orgId, spaces),
    kindsIn(ctx.dbRead, p.orgId, spaces),
    spacesOf(ctx.dbRead, p.orgId),
  ]);
  const asks = desk.rows.filter((r) => isAsk(r.lane));
  const askBy = new Map(asks.flatMap((r, i) => (ITEM_FORMS.has(r.form) ? [[r.key, { row: r, rank: i }] as const] : [])));
  const yours = new Set(askBy.keys());
  const freed = new Set(desk.rows.filter((r) => r.form === 'freed').map((r) => r.key));
  const stopped = new Set(mine.stopped.rows.map((r) => r.key));
  const due = new Map(mine.due.rows.map((r) => [r.key, r.due?.overdue ? ('late' as const) : ('soon' as const)]));
  const byKind = new Map(kinds.map((k) => [k.id, k]));

  const laneOf = laneIn(places);
  const { leaves, tops, epicOf } = leavesOf(places, ask.yours ? items.filter((i) => i.mine || yours.has(i.key)) : items);
  const [starts, shipped] = await Promise.all([startingOf(ctx, ctx.dbRead, p.orgId, leaves.filter(({ i }) => !i.claim_run && !i.held && !i.asked).map(({ i }) => i.id)), shippedAt(ctx, [...tops.values()].map((t) => t.i))]);

  const rows: WorkRow[] = leaves.map(({ i, lane, epic }) => {
    const kind = byKind.get(i.kind_id);
    const state = kind?.definition.states.find((s) => s.id === i.state);
    const starting = starts.get(i.id)?.starting;
    const waits = i.waits ?? [];
    const group = cardGroup({ key: i.key, waitsOn: waits, ...(starting ? { starting } : {}), ...(i.held || i.claim_run ? { held: true as const } : {}), ...(i.asked ? { says: ['asks a question'] } : {}) }, yours);
    const aside = state?.aside === true && group !== 'you';
    const a = askBy.get(i.key);
    const says = starting ? startingWords(starting) : group === 'ready' && i.state === 'shaping' ? (state?.text ?? 'Shaping') : group === 'waiting' && !waits.length ? 'waits on an answer' : undefined;
    const frees = Math.max(i.frees, a?.row.weight.frees ?? 0);
    const own = snags.own.get(i.key);
    return {
      key: i.key,
      title: i.title,
      ...(i.short ? { short: i.short } : {}),
      href: itemHref(i.workspace, i.key),
      lane,
      ...(kind ? { kind: kind.address } : {}),
      ...(epic ? { epic } : {}),
      state: aside ? 'aside' : group,
      ...(starting || i.class === 'in-progress' ? { started: true as const } : {}),
      ...(says ? { says } : {}),
      ...(i.size ? { size: i.size } : {}),
      ...(i.horizon ? { horizon: i.horizon } : {}),
      ...(i.plan ? { plan: i.plan } : {}),
      ...(waits.length ? { waits } : {}),
      ...(frees ? { frees } : {}),
      ...(a ? { ask: a.row.lane, rank: a.rank } : {}),
      moved: dayOf(new Date(i.updated_at)),
      ...(own ? { snags: own } : {}),
      ...(freed.has(i.key) && !starting ? { freed: true as const } : {}),
      ...(stopped.has(i.key) ? { stopped: true as const } : {}),
      ...(due.has(i.key) ? { due: due.get(i.key)! } : {}),
      ...(i.class === 'in-progress' && !i.claim_run && REVIEW.test(i.state) ? { review: true as const } : {}),
    };
  });

  // An ask that is no leaf drawn (a ruling, an approval, an epic's question) is a row of its own, so the List holds every ask the Inbox counts.
  const drawn = new Set(rows.map((r) => r.key));
  const offRow = (r: DeskRow, rank: number): WorkRow[] => {
    if (ITEM_FORMS.has(r.form) && drawn.has(r.key)) return [];
    const slug = /^\/w\/([^/?#]+)/.exec(r.keyHref)?.[1] ?? /^\/w\/([^/?#]+)/.exec(r.href)?.[1];
    const space = slug ? held.bySlug.get(decodeURIComponent(slug)) : undefined;
    const top = tops.get(r.key) ?? tops.get(epicOf.get(r.key) ?? '');
    const lane = top?.lane ?? (space ? laneOf(space.id, space.scope) : undefined);
    if (!lane && !ask.person) return [];
    // A challenge's key is a search, so its row opens the challenge.
    const href = r.keyHref.startsWith('/?') ? r.href : r.keyHref;
    return [{ key: r.key, title: r.title, href, ...(lane ? { lane } : {}), ...(top ? { epic: top.i.key } : {}), state: 'you', ...(r.weight.frees ? { frees: r.weight.frees } : {}), ask: r.lane, rank, ...(r.at ? { moved: r.at.slice(0, 10) } : {}), off: true }];
  };
  const all = [...rows, ...asks.flatMap(offRow)];
  const epics: WorkEpic[] = [...tops.values()].map(({ i, lane }) => {
    const age = shipped.get(i.key);
    const n = snags.under.get(i.key);
    return { key: i.key, name: i.short ?? i.title, title: i.title, href: itemHref(i.workspace, i.key), lane, ...(age === undefined ? {} : { age }), ...(n ? { snags: n } : {}) };
  });
  const kept = found?.keys ? all.filter((r) => found.keys!.has(r.key)) : all;
  const outline = ask.outline ? await outlineOf(kept, ask.outline, (k) => (tops.has(k) ? k : epicOf.get(k)), leaves) : undefined;
  const sent = outline?.rows ?? kept;
  const named = new Set([...sent.filter((r) => !r.off).map((r) => r.key), ...tops.keys()]);
  const under = Object.fromEntries(sent.flatMap((r) => r.waits ?? []).flatMap((k) => (named.has(k) || !epicOf.has(k) ? [] : [[k, epicOf.get(k)!]])));
  const used = new Set(sent.flatMap((r) => r.kind ?? []));
  return {
    rows: sent,
    ...(outline ? { sums: outline.sums, links: outline.links } : {}),
    epics,
    ...(Object.keys(under).length ? { under } : {}),
    kinds: Object.fromEntries(kinds.filter((k) => used.has(k.address)).map((k) => { const { states, labels, numeric } = bulkBar(k); return [k.address, { states, labels, numeric }]; })),
    asks: ask.person ? desk.counts.all : all.filter((r) => r.state === 'you').length,
    days: TOP_DAYS,
    ...(ask.yours ? { yours: true as const } : {}),
    ...(ask.query ? { filter: { query: ask.query, ...(found?.error ? { error: found.error } : {}) } } : {}),
  };
}
