/**
 * A roadmap view's items for one reader (VAN-3036): every item of a kind
 * the reader may see, in the kind's order, with what each card and bar
 * draws: its parts, what it waits on, the age of its proof, when it began
 * and finished and what says so, its forecast, and the milestone it works
 * toward with that milestone's critical chain. A key the reader may not
 * see never leaves here. The answer is capped: open work comes first and
 * the newest finished work fills the room left, and `past` reads the
 * finished work before it, a page at a time (VAN-3051).
 */
import type { RoadmapData, RoadmapItem, RoadmapMilestone, RoadmapPart, EndedBy } from '@vantage/layout';
import type { StateClass } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { agentLabels } from '../auth/agents.ts';
import { dayOf, timeZone } from '../day.ts';
import { badRequest, notFound } from '../http.ts';
import { forecastOf } from '../forecast/plan.ts';
import { holdOf, holdShort } from '../forecast/holds.ts';
import { forecastsWork } from '../forecast/read.ts';
import { reachOf, visibleWhere } from './access.ts';
import { kindNamed, type KindDef, type KindRow, linesUp } from './kinds.ts';
import { itemWhere, type FindQuery } from './where.ts';
import { compileQuery } from './query-compile.ts';
import { laneFieldNamed, laneFieldsOf, lanedBy } from './roadmap-lanes.ts';
import { levelWhere, type Narrow } from './roadmap-levels.ts';
import { ownerLabels } from './owner.ts';
import { dueOf } from './due.ts';
import { proofAtSql, spanFrom, spanSql, type Span } from './dates.ts';
import { horizonOf, orderSql } from './rank.ts';
import type { LabelValue } from './state.ts';
import type { Grade } from './grade.ts';
import { factWhere } from './facts.ts';
import { capacityOf } from '../steering/capacity.ts';
import { lineupPlaces, lineupSql } from '../steering/load.ts';
import { lineupOf } from '../steering/rules.ts';
import { maySteer } from '../steering/text.ts';
import { inFlight } from './streams.ts';
import { programNext } from './next.ts';
import { restOf } from './worked.ts';
import { pulseOf, pulseWords } from './pulse.ts';
import { once } from '../load/loader.ts';
import { kinds } from '../shared/facts.ts';
import { horizonSql } from './item-facts.ts';
import { holdingSql, type HoldingPlan } from './plans.ts';

/** The most items one roadmap draws; a kind past it is read as a list. */
export const ROADMAP_MAX = 400;

const CLASS_LANES: readonly { readonly id: StateClass; readonly text: string }[] = [
  { id: 'not-started', text: 'To do' },
  { id: 'in-progress', text: 'Doing' },
  { id: 'done', text: 'Done' },
  { id: 'parked', text: 'Parked' },
];

interface ItemRow {
  readonly plans: HoldingPlan[] | null;
  readonly id: string;
  readonly kind_id: string;
  readonly parent_id: string | null;
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly class: StateClass;
  readonly labels: Record<string, LabelValue>;
  readonly state_since: Date;
  readonly began: Date | null;
  readonly attested: string | null;
  readonly grade: Grade | null;
  readonly awaits: boolean;
  readonly asking: boolean;
  readonly stale: boolean;
  readonly quiet: boolean;
  readonly workspace: string;
  readonly claim_agent: string | null;
  readonly proof_at: Date | null;
  readonly ticket: boolean;
  readonly owner_kind: 'user' | 'team' | null;
  readonly owner_id: string | null;
  readonly root: string | null;
  readonly span: Span | null;
  readonly horizon: string | null;
  readonly closed: string | null;
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const stateTextOf = (def: KindDef, state: string): string => def.states.find((s) => s.id === state)?.text ?? state;

/** The line under a card's title: the kind's first text label the item fills, other than its short name. */
function noteOf(def: KindDef, labels: Readonly<Record<string, LabelValue>>): string | undefined {
  for (const l of def.labels) if (l.type === 'text' && l.name !== 'short' && typeof labels[l.name] === 'string' && labels[l.name] !== '') return String(labels[l.name]);
  return undefined;
}

const ENDED_BY: Readonly<Record<Grade, EndedBy>> = { proven: 'proof', approved: 'approved', attested: 'attested' };

/** When a finished item finished, and how sure that is (VAN-3079): the day a person attested, else when it got there; its grade, or the tracker that closed its ticket. */
function endedOf(r: ItemRow): { ended?: string; endedBy?: EndedBy; awaitsProof?: boolean } {
  if (r.class !== 'done') return {};
  const by = r.ticket && r.grade === 'attested' ? 'ticket' : ENDED_BY[r.grade ?? 'proven'];
  return { ended: r.attested ?? dayOf(r.state_since), endedBy: by, ...(r.awaits ? { awaitsProof: true } : {}) };
}

/** What a roadmap is narrowed by: the same filters a list takes, and a milestone to end at. */
export type RoadmapQuery = Pick<FindQuery, 'state' | 'owner' | 'holder' | 'scope' | 'labels' | 'due' | 'fact'> & { readonly toward?: string | undefined; /** The item query (VAN-3042), which narrows the kind's items further. */ readonly query?: string | undefined } & RoadmapPlace;

/** Where on a roadmap a read stands (VAN-3051): one kind among its items and all below them, and a page of its finished work. */
export interface RoadmapPlace {
  /** A kind's address. */
  readonly level?: string | undefined;
  /** `newest`, or the `next` of the page before. */
  readonly past?: string | undefined;
  /** A field its lanes are read by (VAN-3050): `scope` for the team that owns the work, or any other. */
  readonly lanes?: string | undefined;
}

type ReachOf = Awaited<ReturnType<typeof reachOf>>;

/** One kind's roadmap: its items the reader may see, narrowed by the filters and the query. */
export async function roadmapOf(ctx: AppContext, p: Principal, prefix: string, opts: RoadmapQuery = {}): Promise<RoadmapData & { more: number }> {
  const kind = await kindNamed(ctx.dbRead, p.orgId, prefix);
  const reach = await reachOf(ctx, p);
  if (!kind) throw notFound(`kind ${prefix}`);
  const { toward, query, level, past, lanes, ...filters } = opts;
  const narrowed = query ? (await compileQuery(ctx, p, reach, query)).find : undefined;
  const find: FindQuery = { ...filters, kinds: [kind.address], ...(narrowed ? { not: [{ not: [narrowed] }] } : {}) };
  const at = level ? await levelWhere(ctx, p, reach, await itemWhere(ctx, p, find, reach), level) : undefined;
  const out = await drawRoadmap(ctx, p, reach, at ? await kindsIn(ctx, at) : [kind], find, toward, { prefix: kind.address, name: kind.name }, { at, past: cursorOf(past), lanes });
  if (!out.items.length && !reach.roles.has(kind.workspace_id)) throw notFound(`kind ${prefix}`);
  return out;
}

/** The most kinds one query's roadmap draws in its lanes. */
const QUERY_KINDS = 50;

/**
 * Any set of items a query names, as a roadmap across their kinds
 * (VAN-3068): a workspace's own roadmap, a saved query's board, a view
 * that names a query and no kind. Its lanes are the horizons when every
 * kind it draws has one, else the state classes.
 */
export async function queryRoadmap(ctx: AppContext, p: Principal, query: string, opts: { readonly toward?: string | undefined; readonly title?: string | undefined } & RoadmapPlace = {}): Promise<RoadmapData & { more: number }> {
  const reach = await reachOf(ctx, p);
  const { find } = await compileQuery(ctx, p, reach, query);
  const drawn = await itemWhere(ctx, p, find, reach);
  const at = opts.level ? await levelWhere(ctx, p, reach, drawn, opts.level) : drawn;
  return drawRoadmap(ctx, p, reach, await kindsIn(ctx, at), find, opts.toward, { prefix: '', name: opts.title ?? 'Roadmap' }, { at, past: cursorOf(opts.past), lanes: opts.lanes });
}

/** The kinds of the items a condition holds. */
const kindsIn = (ctx: AppContext, { where, params }: Narrow): Promise<KindRow[]> =>
  ctx.dbRead.query<KindRow>(`select * from item_kinds where id in (select distinct i.kind_id from items i join item_kinds k on k.id = i.kind_id where ${where.join(' and ')}) order by address limit ${QUERY_KINDS}`, params);

/** A place in the finished work: the newest, or just before one item. */
type PastCursor = 'newest' | { readonly closed: string; readonly id: string };

function cursorOf(text: string | undefined): PastCursor | undefined {
  if (text === undefined || text === 'newest') return text;
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)~([\w-]{1,64})$/.exec(text);
  if (!m || Number.isNaN(Date.parse(m[1]!))) throw badRequest('past is newest, or the past.next an answer gave');
  return { closed: m[1]!, id: m[2]! };
}

/** When an item closed, as its card says it (VAN-3079): the start of the day a person attested, else the moment it got there. `$n` is the estate's time zone. */
const closedSql = (n: number): string => `case when i.class = 'done' then coalesce(i.attested::timestamp at time zone $${n}::text, i.state_since) end`;

export async function drawRoadmap(ctx: AppContext, p: Principal, reach: ReachOf, kinds: readonly KindRow[], find: FindQuery, toward: string | undefined, title: RoadmapData['kind'], read: { /** The condition that holds its items, when it is not the query's own. */ readonly at?: Narrow | undefined; readonly past?: PastCursor | undefined; readonly lanes?: string | undefined } = {}): Promise<RoadmapData & { more: number }> {
  const by = read.lanes ? laneFieldNamed(kinds, read.lanes) : undefined;
  const defs = new Map(kinds.map((k) => [k.id, k.definition]));
  const lists = kinds.map((k) => horizonOf(k.definition));
  // Lanes by horizon only when every kind drawn has one: an item with none would have no lane.
  const horizons = lists.length && lists.every((h) => h) ? [...new Set(lists.flatMap((h) => [...h!]))] : undefined;
  const held = read.at ?? (await itemWhere(ctx, p, find, reach));
  const [where, params] = [[...held.where], [...held.params]];
  // A roadmap sorted by a scope's lineup (VAN-3086) draws each lane in the lineup's order; its drag writes the lineup.
  const lineup = find.sort?.by === 'lineup' ? (find.sort.scope ?? find.scope) : undefined;
  const ahead = lineup ? `${lineupSql(await lineupPlaces(ctx.db, await lineupOf(ctx.db, p.orgId, lineup)), params)}, ` : '';
  const order = `${ahead}${orderSql(!!horizons)}`;
  const seen = visibleWhere(reach, params.length + 1);
  params.push(...seen.params, timeZone());
  const closed = closedSql(params.length);
  if (read.past) where.push("i.class = 'done'");
  if (read.past && read.past !== 'newest') {
    params.push(read.past.closed, read.past.id);
    where.push(`(${closed}, i.id collate "C") < ($${params.length - 1}::timestamptz, $${params.length}::text)`);
  }
  // Open work is never left out for finished work: that comes newest first, and what is left of it is a page away.
  const pick = `case i.class when 'done' then 1 when 'parked' then 2 else 0 end, ${closed} desc nulls last, case when i.class = 'done' then i.id collate "C" end desc, ${order}`;
  // The items drawn are picked and ordered first, and only they are worked out with their kind: never every item that matches.
  const rows = await ctx.dbRead.query<ItemRow>(
    `select i.id, i.kind_id, i.parent_id, i.key, i.title, i.state, i.class, i.labels, i.state_since, i.began, i.attested::text as attested, i.grade, ${factWhere('unproven')} as awaits, ${factWhere('waiting')} as asking, ${factWhere('stale')} as stale, ${factWhere('quiet')} as quiet,
            (select w.slug from workspaces w where w.id = i.workspace_id) as workspace,
            case when i.claim_until > now() then i.claim_agent end as claim_agent,
            greatest(
              ${proofAtSql('i.id', false)},
              (select max(substring(l.target from '@([^@]+)$'))::timestamptz from item_links l where l.item_id = i.id and l.rel = 'proof' and l.target like 'commit:%'),
              (select max(substring(l.target from '@([^@]+)@[0-9a-f]+$'))::timestamptz from item_links l where l.item_id = i.id and l.rel = 'proof' and l.target like 'release:%')
            ) as proof_at,
            exists (select 1 from item_links l where l.item_id = i.id and l.rel = 'came-from' and l.target like 'ticket:%') as ticket,
            i.owner_kind, i.owner_id, k.root as root, ${spanSql('i.id')} as span, ${horizonSql('i')} as horizon, to_char(${closed} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as closed, ${holdingSql('h.holder', seen.sql)} as plans
       from (select i.* from items i join item_kinds k on k.id = i.kind_id where ${where.join(' and ')} order by ${pick} limit ${ROADMAP_MAX + 1}) i join item_kinds k on k.id = i.kind_id cross join lateral (select i.id as holder) h
       order by ${order}`,
    params,
  );
  const { kept, past } = cutOf(rows);
  const shown = kept.filter((r) => defs.has(r.kind_id));
  const ids = shown.map((r) => r.id);
  const keyOf = new Map(shown.map((r) => [r.id, r.key]));
  const parentOf = await parentKeys(ctx, reach, shown.flatMap((r) => (r.parent_id && !keyOf.has(r.parent_id) ? [r.parent_id] : [])));
  const parts = await partsOf(ctx, reach, p.orgId, ids);
  const waits = await waitsOf(ctx, reach, p.orgId, ids);
  const unheld = await unheldWaitsOf(ctx, p.orgId, ids);
  const agents = await agentLabels(ctx.dbRead, shown.map((r) => r.claim_agent));
  const owners = await ownerLabels(ctx.dbRead, shown.map((r) => (r.owner_kind && r.owner_id ? { kind: r.owner_kind, id: r.owner_id } : null)));
  const fc = await forecastOf(ctx.db, p.orgId);
  const today = dayOf();
  const items: RoadmapItem[] = shown.map((r) => {
    const def = defs.get(r.kind_id)!;
    const f = forecastsWork(def) && (r.class === 'not-started' || r.class === 'in-progress') ? fc.items[r.id] : undefined;
    const held = holdShort(holdOf(fc, f));
    const list = parts.get(r.id) ?? [];
    const open = r.class === 'not-started' || r.class === 'in-progress';
    const note = noteOf(def, r.labels);
    const promised = r.labels['promised'];
    // The plan is the item's own start and end, or for a parent the span its parts give it.
    const span = spanFrom(r.span);
    const [start, end] = [r.labels['start'] ?? span?.start, r.labels['end'] ?? span?.end].map((v) => (typeof v === 'string' ? v : undefined));
    const owner = r.owner_kind && r.owner_id ? owners.get(`${r.owner_kind}:${r.owner_id}`) : undefined;
    const due = dueOf(r.labels, r.class, today, ctx.config.DUE_SOON_DAYS);
    const short = r.labels['short'];
    const parent = r.parent_id ? (keyOf.get(r.parent_id) ?? parentOf.get(r.parent_id)) : undefined;
    return {
      key: r.key,
      title: r.title,
      ...(typeof short === 'string' && short.trim() ? { short: short.trim() } : {}),
      ...(parent ? { parent } : {}),
      state: r.state,
      stateText: stateTextOf(def, r.state),
      class: r.class,
      lane: horizons ? (r.horizon ?? '') : r.class,
      url: itemUrl(r.workspace, r.key),
      ...(note ? { note } : {}),
      parts: { done: list.filter((x) => x.class === 'done').length, total: list.length },
      ...(list.length ? { partList: [...list.filter((x) => x.class !== 'done'), ...list.filter((x) => x.class === 'done')] } : {}),
      ...(r.plans?.length ? { plans: r.plans } : {}),
      waitsOn: waits.get(r.id) ?? [],
      ...(r.proof_at ? { proofAt: dayOf(r.proof_at) } : {}),
      ...(r.began ? { began: dayOf(r.began) } : {}),
      ...endedOf(r),
      ...(f ? { forecast: { p50: f.p50, p85: f.p85, ...(by && f.start ? { start: f.start } : {}), ...(held ? { held } : {}) } } : {}),
      ...(start || end ? { planned: { ...(start ? { start } : {}), ...(end ? { end } : {}) } } : {}),
      ...(typeof promised === 'string' ? { promised } : {}),
      ...(r.claim_agent && agents.get(r.claim_agent) ? { run: agents.get(r.claim_agent)! } : {}),
      ...(r.asking ? { asking: true } : {}),
      ...(owner ? { owner } : {}),
      ...(due ? { due: { date: due.date, overdue: due.overdue, soon: due.soon } } : {}),
      ...listed('facts', [r.stale && 'stale', r.quiet && 'quiet', open && (waits.get(r.id) ?? []).length > 0 && 'blocked', r.awaits && 'unproven']),
      ...listed('gaps', [open && r.root === 'roadmap-item' && !list.length && 'no-parts', open && !r.began && !f && !start && !end && 'undated', open && unheld.has(r.id) && 'wait-unheld']),
    };
  });
  const lanes = { byHorizon: horizons !== undefined, lanes: horizons ? horizons.map((h) => ({ id: h, text: capital(h) })) : CLASS_LANES };
  // A page of the past is items alone: the plan around them came with the first read.
  if (read.past) {
    const page: RoadmapData = { kind: title, ...lanes, items, today, ...(past ? { past } : {}) };
    return { ...(by ? await lanedBy(ctx, p, reach, kinds, page, by) : page), more: 0 };
  }
  const milestones = await milestonesOf(ctx, reach, p.orgId, kinds.map((k) => k.id), keyOf, toward);
  const milestone = milestones[0];
  // Started work comes first, by stream, where a kind drawn counts it (VAN-3164).
  const counting = kinds.filter((k) => linesUp(k.definition) || restOf(k.definition));
  const flying = counting.length ? await inFlight(ctx.dbRead, p.orgId, counting.map((k) => k.id)) : undefined;
  const link = (x: { workspace: string; key: string }): string => itemUrl(x.workspace, x.key);
  const inFlightData = flying?.map((g) => ({ ...(g.top ? { stream: { key: g.top.key, title: g.top.title, url: link(g.top) } } : {}), items: g.items.map((x) => ({ key: x.key, title: x.title, stateText: stateTextOf(defs.get(x.kindId) ?? counting[0]!.definition, x.state), url: link(x), ...(x.holder ? { holder: x.holder } : {}) })) }));
  const pulse = await pulseOf(ctx.dbRead, p.orgId, kinds.map((k) => k.id));
  const capacity = horizons ? await capacityOf(ctx, p, { kinds: kinds.map((k) => k.id) }) : [];
  const up = counting.length ? await programNext(ctx.dbRead, p.orgId, counting.map((k) => k.id)) : undefined;
  const nextData = up?.map((g) => ({
    ...(g.top ? { stream: { key: g.top.key, title: g.top.title, url: link(g.top) } } : {}),
    ...(g.next ? { item: { key: g.next.key, title: g.next.title, url: link(g.next) } } : {}),
    skipped: g.skipped.map((x) => ({ key: x.key, title: x.title, why: x.why, url: link(x) })),
  }));
  const data: RoadmapData = {
    kind: title,
    author: lineup ? await maySteer(ctx, p, lineup) : kinds.length > 0 && kinds.every((k) => reach.roles.get(k.workspace_id) === 'author'),
    ...(lineup ? { lineup } : {}),
    ...lanes,
    items,
    laneFields: laneFieldsOf(kinds),
    today,
    ...(milestone ? { milestone } : {}),
    ...(milestones.length > 1 ? { milestones } : {}),
    ...(inFlightData ? { inFlight: inFlightData } : {}),
    ...(nextData ? { next: nextData } : {}),
    ...(pulse ? { pulse: { ...pulse, words: pulseWords(pulse) } } : {}),
    ...(capacity.length ? { capacity } : {}),
    ...(past ? { past } : {}),
  };
  return { ...(by ? await lanedBy(ctx, p, reach, kinds, data, by) : data), more: Math.max(0, rows.length - ROADMAP_MAX) };
}

/** The rows a read keeps of one more than it may, in the order they came, and where its finished work stops when some is left. */
function cutOf(rows: readonly ItemRow[]): { readonly kept: readonly ItemRow[]; readonly past?: { readonly from: string; readonly next: string } } {
  if (rows.length <= ROADMAP_MAX) return { kept: rows };
  // The one row too many is the last picked: a parked item, else the oldest finished one, else the last open one.
  const done = rows.filter((r) => r.closed !== null).sort((a, b) => (a.closed === b.closed ? (a.id < b.id ? 1 : -1) : a.closed! < b.closed! ? 1 : -1));
  const parked = rows.filter((r) => r.class === 'parked');
  const over = parked.at(-1) ?? done.at(-1) ?? rows.at(-1)!;
  const kept = rows.filter((r) => r !== over);
  if (parked.length) return { kept };
  const last = done.at(-2);
  // With no room for any, the past starts at the newest.
  return { kept, past: last ? { from: endedOf(last).ended!, next: `${last.closed}~${last.id}` } : { from: dayOf(), next: 'newest' } };
}

/** The keys of the parents a read did not draw, for the reader who may see them. */
async function parentKeys(ctx: AppContext, reach: ReachOf, ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
  if (!ids.length) return new Map();
  const vis = visibleWhere(reach, 2);
  const rows = await ctx.dbRead.query<{ id: string; key: string }>(`select i.id, i.key from items i where i.id = any($1::text[]) and ${vis.sql}`, [[...new Set(ids)], ...vis.params]);
  return new Map(rows.map((r) => [r.id, r.key]));
}

/** A list kept only when it holds something, as one field of an item. */
function listed<K extends 'facts' | 'gaps', T extends string>(name: K, xs: readonly (T | false)[]): Partial<Record<K, T[]>> {
  const kept = xs.filter((x): x is T => x !== false);
  return kept.length ? ({ [name]: kept } as Partial<Record<K, T[]>>) : {};
}

/** The items that wait on open work nobody holds, owns, or has claimed (VAN-3126): nobody will move what they wait on. */
async function unheldWaitsOf(ctx: AppContext, orgId: string, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await ctx.dbRead.query<{ item_id: string }>(
    `select distinct l.item_id from item_links l join items w on w.id = l.target
      where l.rel = 'waits-on' and w.org_id = $1 and l.item_id = any($2::text[]) and w.class in ('not-started', 'in-progress')
        and w.holders = '[]'::jsonb and w.owner_id is null and not (w.claim_until is not null and w.claim_until > now())`,
    [orgId, ids],
  );
  return new Set(rows.map((r) => r.item_id));
}

/** Each item's parts the reader may see, with their state in their own kind's words. */
/** An item's page on the hub. */
const itemUrl = (workspace: string, key: string): string => `/w/${encodeURIComponent(workspace)}/work/${encodeURIComponent(key)}`;

async function partsOf(ctx: AppContext, reach: ReachOf, orgId: string, ids: readonly string[]): Promise<Map<string, RoadmapPart[]>> {
  const out = new Map<string, RoadmapPart[]>();
  if (!ids.length) return out;
  const vis = visibleWhere(reach, 3);
  // Each part's kind comes from the kinds every process holds, never its definition sent again with every row.
  const [rows, held] = await Promise.all([
    ctx.dbRead.query<{ parent_id: string; key: string; title: string; state: string; class: StateClass; kind_id: string; workspace: string }>(
      `select i.parent_id, i.key, i.title, i.state, i.class, i.kind_id, (select w.slug from workspaces w where w.id = i.workspace_id) as workspace from items i where i.org_id = $1 and i.parent_id = any($2::text[]) and ${vis.sql} order by i.number`,
      [orgId, ids, ...vis.params],
    ),
    kinds(ctx.dbRead, orgId),
  ]);
  for (const r of rows) {
    const list = out.get(r.parent_id) ?? [];
    const def = held.byId.get(r.kind_id)?.definition;
    list.push({ key: r.key, title: r.title, class: r.class, stateText: def ? stateTextOf(def, r.state) : r.state, url: itemUrl(r.workspace, r.key) });
    out.set(r.parent_id, list);
  }
  return out;
}

/** The open items each item waits on that the reader may see, by key. */
async function waitsOf(ctx: AppContext, reach: ReachOf, orgId: string, ids: readonly string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!ids.length) return out;
  const vis = visibleWhere(reach, 3);
  const rows = await ctx.dbRead.query<{ item_id: string; key: string }>(
    `select l.item_id, i.key from item_links l join items i on i.id = l.target where l.rel = 'waits-on' and i.org_id = $1 and l.item_id = any($2::text[]) and i.class in ('not-started', 'in-progress') and ${vis.sql} order by i.key`,
    [orgId, ids, ...vis.params],
  );
  for (const r of rows) out.set(r.item_id, [...(out.get(r.item_id) ?? []), r.key]);
  return out;
}

/** The most milestones a timeline draws. */
const MILESTONES_MAX = 12;

/** The milestone named, or else every open one the kind's items work toward, soonest first (VAN-3053), each with its chain kept to the keys drawn. */
async function milestonesOf(ctx: AppContext, reach: ReachOf, orgId: string, kindIds: readonly string[], keyOf: ReadonlyMap<string, string>, toward: string | undefined): Promise<RoadmapMilestone[]> {
  const vis = visibleWhere(reach, 3);
  const args = [orgId, toward ?? [...kindIds], ...vis.params];
  const rows = await once(`roadmap-milestones\n${JSON.stringify(args)}`, ['items', 'item_rows', 'item_links'], () =>
    ctx.dbRead.query<{ id: string; key: string; title: string }>(
      toward
        ? `select i.id, i.key, i.title from items i where i.org_id = $1 and i.key = $2 and ${vis.sql}`
        : `select distinct m.id, m.key, m.title from item_links l join items s on s.id = l.item_id join items m on m.id = l.target join items i on i.id = m.id where l.rel = 'toward' and s.org_id = $1 and s.kind_id = any($2::text[]) and m.class in ('not-started', 'in-progress') and ${vis.sql}`,
      args,
    ),
  );
  if (!rows.length) return [];
  const fc = await forecastOf(ctx.db, orgId);
  const picks = rows.map((r) => ({ r, m: fc.milestones[r.id] })).sort((a, b) => (a.m?.date ?? a.m?.p85 ?? '9999').localeCompare(b.m?.date ?? b.m?.p85 ?? '9999')).slice(0, MILESTONES_MAX);
  const drawn = new Set(keyOf.values());
  const towardRows = await ctx.dbRead.query<{ item_id: string; target: string }>(`select l.item_id, l.target from item_links l where l.rel = 'toward' and l.target = any($1::text[])`, [picks.map((x) => x.r.id)]);
  return picks.map((pick) => {
    const m = pick.m;
    const held = holdShort(holdOf(fc, m));
    return {
      key: pick.r.key,
      title: pick.r.title,
      ...(m?.date ? { date: m.date } : {}),
      ...(m?.p50 ? { p50: m.p50 } : {}),
      ...(m?.p85 ? { p85: m.p85, ...(held ? { held } : {}) } : {}),
      atRisk: m?.atRisk ?? false,
      path: (m?.path ?? []).map((s) => s.key).filter((k) => drawn.has(k)),
      slack: Object.fromEntries((m?.slack ?? []).filter((s) => drawn.has(s.key)).map((s) => [s.key, s.slack])),
      toward: towardRows.filter((t) => t.target === pick.r.id).map((t) => keyOf.get(t.item_id)).filter((k): k is string => k !== undefined),
    };
  });
}
