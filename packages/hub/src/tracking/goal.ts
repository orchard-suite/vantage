/**
 * Goals (VAN-3085, VAN-3105, VAN-3108). A goal is not work: it names a
 * year or a period, its owner's review weight, a baseline and a target,
 * and a measure; a parent rolls it up by its link's share alone. Its progress is worked out on every read and never stored, in
 * two parts (goal-parts.ts): attributed, what the record supports, and
 * attested, what its owner adds on top. Only a `measured` event sets
 * `current` and only an `attested` event sets `attested`, so each part's
 * history is its events.
 */
import type { StateClass } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { dayOf } from '../day.ts';
import { isBehind, paceIn, paceText } from './goal-pace.ts';
import { confidenceOf, confidenceText, type ConfidenceMark } from './goal-owner.ts';
import { kindById, rootOf, type KindDef } from './kinds.ts';
import { categoryText, goalSettings } from './goal-settings.ts';
import { reachOf, visibleWhere } from './access.ts';
import type { ItemState, LabelValue } from './state.ts';
import { hasOwnSlot, partsHistory, partsOf, totalOf, type Own, type Parts, type PartsPoint, type Slot, type TreeNode } from './goal-parts.ts';

export function isGoal(def: Pick<KindDef, 'base' | 'root'>): boolean {
  return rootOf(def) === 'goal';
}

/** How deep a rollup reads children of children, and how high a line of sight climbs; a deeper tree is read as far as this. */
export const DEPTH = 6;
/** The most children a card lists; the rest are counted. */
export const CHILDREN_MAX = 50;
/** The most readings a chart draws; a goal measured more often draws its newest. */
export const READINGS_MAX = 400;

const num = (v: LabelValue | undefined): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** The measure's share of the way from baseline to target, 0 to 1, or undefined until all three are set. */
export function measureShare(labels: Readonly<Record<string, LabelValue>>): number | undefined {
  const base = num(labels['baseline']) ?? 0;
  const target = num(labels['target']);
  const current = num(labels['current']);
  if (target === undefined || current === undefined || target === base) return undefined;
  return Math.min(1, Math.max(0, (current - base) / (target - base)));
}

/** A child as its parent's rollup reads it. */
export interface ChildRow {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly class: StateClass;
  readonly workspace: string;
  readonly labels: Readonly<Record<string, LabelValue>>;
  /** Its link's share of this parent (VAN-3104); null when the link names none. */
  readonly share: number | null;
  /** Whether the caller may see it: one they may not is counted, never named. */
  readonly visible: boolean;
}

/**
 * A child as its parent's card shows it. A reader of the parent sees every
 * child's key, title, state, share, and progress, even one they may not
 * open (VAN-3108); its notes, measures, and files stay with the child.
 */
export interface ChildView {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly workspace: string;
  /** Its link's share of this parent (VAN-3104); absent when the link names none. */
  readonly share?: number;
  /** The reader may not open it: they see it here and nothing more. */
  readonly closed?: true;
  /** Its total, the two parts added. */
  readonly progress?: number;
  readonly attributed?: number;
  readonly attested: number;
}

/** A goal this one is part of, with its share of it. */
export interface ParentView {
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly share?: number;
}

/** What links toward a goal: how many, and how many are done; a dropped item counts for neither. */
export interface TowardView {
  readonly total: number;
  readonly done: number;
  readonly counts: Readonly<Record<StateClass, number>>;
}

export interface GoalView {
  /** Its total, 0 to 1: the two parts added, held at the target; undefined while neither says anything. */
  readonly progress?: number;
  /** What the record supports, 0 to 1 (VAN-3105); undefined while nothing measures it. */
  readonly attributed?: number;
  /** What its owner vouches for on top, 0 to 1, held at what is left to the target. */
  readonly attested: number;
  /** Where its attributed part comes from. */
  readonly basis: 'measure' | 'children' | 'toward' | 'none';
  /** On a parent: its owner's own work, one more child at its `own` share (VAN-3105). */
  readonly own?: { readonly share?: number; readonly progress?: number };
  /** Its owner's attestations: how many, their points in all (0 to 100), and the newest. */
  readonly attestations: { readonly count: number; readonly points: number; readonly last?: string };
  /** How sure its owner is of it, as they last said (VAN-3161); absent until they say. */
  readonly confidence?: ConfidenceMark;
  readonly measure: {
    readonly baseline?: number;
    readonly target?: number;
    readonly current?: number;
    readonly unit?: string;
    readonly share?: number;
    readonly how: 'manual' | 'source';
    readonly reads?: string;
    readonly readings: number;
    readonly last?: string;
  };
  /** Its children, and the total they and its owner's own work roll up to by share; `closed` counts those the reader may not open, and `hidden` those in a protected area the reader is not cleared for, which are counted and never named (VAN-2035). */
  readonly children: { readonly total: number; readonly closed: number; readonly hidden?: number; readonly rolled?: number; readonly rows: readonly ChildView[] };
  /** The goals it is part of, the first its place in the tree, each with its share of that parent (VAN-3104). */
  readonly parents: readonly ParentView[];
  readonly toward: TowardView;
  /** The shares under its parents, and its owner's review weights for its year, where they do not sum to 100, in words (VAN-3108). */
  readonly weights?: string;
  /** The shares under this goal alone, where they do not sum to 100 or some have none, in words: what a list says on this goal's line, and nowhere else (VANW-907). */
  readonly shares?: string;
  /** Its category, when its kind lists categories and this is not one of them (VAN-3108). */
  readonly category?: string;
  readonly period?: { readonly start: string; readonly end: string };
  /** How much of its own period has passed, 0 to 1 (VAN-3159); absent for a goal with no period. */
  readonly pace?: number;
  /** Its progress is behind its own pace. */
  readonly behind?: true;
}

/** A goal's period: its start and end, or its year. */
export function periodOf(labels: Readonly<Record<string, LabelValue>>): { start: string; end: string } | undefined {
  const start = labels['start'];
  const end = labels['end'];
  if (typeof start === 'string' && typeof end === 'string') return { start, end };
  const year = num(labels['year']);
  return year === undefined ? undefined : { start: `${year}-01-01`, end: `${year}-12-31` };
}

/** The year a goal is read in: its `year`, or the year its period ends. */
export function yearOf(labels: Readonly<Record<string, LabelValue>>): number | undefined {
  const p = periodOf(labels);
  return p ? Number(p.end.slice(0, 4)) : undefined;
}

/** Shares or weights against 100, in words: their sum when it is not 100, and how many goals have none; undefined when they sum to 100 and every one is set, or none is. */
export function weightsText(weights: readonly (number | undefined)[], among: string, under = ''): string | undefined {
  const set = weights.filter((w): w is number => w !== undefined);
  const unset = weights.length - set.length;
  // Goals with no weight are one fact, said once beside the sum (VANW-907).
  const none = unset ? `${unset} goal${unset === 1 ? '' : 's'}${under} ha${unset === 1 ? 's' : 've'} no weight` : undefined;
  if (!set.length) return undefined;
  const sum = Math.round(set.reduce((s, w) => s + w, 0) * 100) / 100;
  if (sum === 100) return none;
  return `${among} sum to ${sum}, not 100${none ? `; ${none}` : ''}`;
}

/** The share done of what links toward a goal. */
export function towardShare(t: TowardView): number | undefined {
  const live = t.total - t.counts.parked;
  return live > 0 ? t.done / live : undefined;
}

const DROPPED = 'dropped';
const GOAL_ROOT = "k.root = 'goal'";

export async function childrenOf(db: Db, ids: readonly string[]): Promise<(Omit<ChildRow, 'visible'> & { parent: string; workspace_id: string; owned: boolean; area: boolean })[]> {
  if (!ids.length) return [];
  return db.query(
    `select i.id, i.key, i.title, i.state, i.class, i.labels, i.workspace_id, w.slug as workspace, w.kind = 'area' as area, l.target as parent, l.share, i.owner_id is not null as owned
       from item_links l join items i on i.id = l.item_id join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where l.rel = 'part-of' and l.target = any($1::text[]) and ${GOAL_ROOT} and i.state <> '${DROPPED}'
      order by i.key`,
    [[...ids]],
  );
}

export async function towardOf(db: Db, ids: readonly string[]): Promise<Map<string, TowardView>> {
  const out = new Map<string, TowardView>();
  if (!ids.length) return out;
  const rows = await db.query<{ target: string; class: StateClass; n: number }>("select l.target, i.class, count(*)::int as n from item_links l join items i on i.id = l.item_id where l.rel = 'toward' and l.target = any($1::text[]) group by l.target, i.class", [[...ids]]);
  for (const id of ids) {
    const counts: Record<StateClass, number> = { 'not-started': 0, 'in-progress': 0, done: 0, parked: 0 };
    for (const r of rows.filter((x) => x.target === id)) counts[r.class] = Number(r.n);
    out.set(id, { total: Object.values(counts).reduce((s, x) => s + x, 0), done: counts.done, counts });
  }
  return out;
}

/** A goal's own inputs: its owner's own work from evidence, its attestations' points, and its owner's share among its children. */
export function ownOf(labels: Readonly<Record<string, LabelValue>>, toward: TowardView | undefined, owned: boolean): Own {
  const attributed = measureShare(labels) ?? (toward ? towardShare(toward) : undefined);
  return { attributed, points: num(labels['attested']) ?? 0, weight: num(labels['own']), owned };
}

type GoalParts = Parts & { readonly rolled?: Parts };

/** Each goal's two parts, read down its tree to `DEPTH`: a measure never stops the rollup (VAN-3105). */
export async function partsTree(db: Db, goals: readonly { id: string; labels: Readonly<Record<string, LabelValue>>; owned: boolean }[], depth = 0): Promise<Map<string, GoalParts>> {
  const out = new Map<string, GoalParts>();
  if (!goals.length) return out;
  const ids = [...new Set(goals.map((g) => g.id))];
  const kids = depth < DEPTH ? await childrenOf(db, ids) : [];
  const below = await partsTree(db, kids, depth + 1);
  const toward = await towardOf(db, ids);
  for (const g of goals) {
    const slots: Slot[] = kids.filter((k) => k.parent === g.id).map((k) => ({ ...(below.get(k.id) ?? { attested: 0 }), ...weightOf(shareUnder(k)) }));
    out.set(g.id, partsOf(ownOf(g.labels, toward.get(g.id), g.owned), slots));
  }
  return out;
}

/** A child's share of one parent: its link's share alone (VAN-3108); a child's `weight` is its owner's review weight and never rolls up. */
export const shareUnder = (k: { share: number | null }): number | undefined => (k.share !== null ? Number(k.share) : undefined);
const weightOf = (w: number | undefined): { weight?: number } => (w === undefined ? {} : { weight: w });

/** An owner's review weights for a year: whose, and which year. */
interface OwnerYear {
  readonly kind: string;
  readonly id: string;
  readonly year: number;
}
const ownerYearKey = (o: OwnerYear): string => `${o.kind}\n${o.id}\n${o.year}`;

/** Each owner's review weights for its year, across every workspace, dropped goals left out (VAN-3108), in one read for them all. */
async function ownerWeights(db: Db, orgId: string, owners: readonly OwnerYear[]): Promise<Map<string, (number | undefined)[]>> {
  const asks = [...new Map(owners.map((o) => [ownerYearKey(o), o])).values()];
  const out = new Map(asks.map((o) => [ownerYearKey(o), [] as (number | undefined)[]]));
  if (!asks.length) return out;
  const rows = await db.query<OwnerYear & { labels: Record<string, LabelValue> }>(
    `select o.kind, o.id, o.year, i.labels from unnest($2::text[], $3::text[], $4::int[]) as o(kind, id, year)
       join items i on i.org_id = $1 and i.owner_kind = o.kind and i.owner_id = o.id join item_kinds k on k.id = i.kind_id
      where ${GOAL_ROOT} and i.state <> '${DROPPED}'
        and (i.labels ->> 'year' = o.year::text or (i.labels ->> 'start' <= (o.year || '-12-31') and i.labels ->> 'end' >= (o.year || '-01-01')))`,
    [orgId, asks.map((o) => o.kind), asks.map((o) => o.id), asks.map((o) => o.year)],
  );
  for (const r of rows) out.get(ownerYearKey({ ...r, year: Number(r.year) }))?.push(num(r.labels['weight']));
  return out;
}

/** What goals' cards read, each read once for all of them (VAN-3123), however many goals a page shows. */
interface GoalReads {
  readonly kids: readonly (Omit<ChildRow, 'visible'> & { parent: string; workspace_id: string; owned: boolean; area: boolean })[];
  /** The children the reader may see. */
  readonly seen: ReadonlySet<string>;
  readonly below: ReadonlyMap<string, GoalParts>;
  readonly toward: ReadonlyMap<string, TowardView>;
  readonly events: readonly { item_id: string; type: string; n: number; last: Date | null; note: string | null }[];
  readonly kinds: ReadonlyMap<string, { definition: KindDef } | undefined>;
  /** Each goal's parents: their keys and `own` shares, every child under them, and whether the reader may name them. */
  readonly ups: ReadonlyMap<string, { key: string; title: string; workspace: string; shut: boolean; labels: Record<string, LabelValue> }>;
  readonly siblings: readonly { parent: string; share: number | null }[];
  readonly weights: ReadonlyMap<string, (number | undefined)[]>;
}

async function goalReads(ctx: AppContext, p: Principal, items: readonly ItemState[]): Promise<GoalReads> {
  const db = ctx.dbRead;
  const ids = [...new Set(items.map((i) => i.id))];
  const parents = [...new Set(items.flatMap((i) => i.links.filter((l) => l.rel === 'part-of').map((l) => l.target)))];
  const vis = visibleWhere(await reachOf(ctx, p), 2);
  const owners = items.flatMap((i): OwnerYear[] => {
    const year = yearOf(i.labels);
    return i.owner && year !== undefined && i.state !== DROPPED ? [{ kind: i.owner.kind, id: i.owner.id, year }] : [];
  });
  const [kids, toward, events, siblings, ups, weights, kinds] = await Promise.all([
    childrenOf(db, ids),
    towardOf(db, ids),
    db.query<GoalReads['events'][number]>("select item_id, type, count(*)::int as n, max(at) as last, (array_agg(data ->> 'note' order by position desc))[1] as note from item_events where item_id = any($1::text[]) and type in ('measured', 'attested', 'confidence') group by item_id, type", [ids]),
    childrenOf(db, parents),
    parents.length
      ? db.query<{ id: string; key: string; title: string; workspace: string; shut: boolean; labels: Record<string, LabelValue> }>(`select i.id, i.key, i.title, i.labels, w.slug as workspace, (w.kind = 'area' and not ${vis.sql}) as shut from items i join workspaces w on w.id = i.workspace_id where i.id = any($1::text[])`, [parents, ...vis.params])
      : Promise.resolve([]),
    ownerWeights(db, items[0]!.orgId, owners),
    Promise.all([...new Set(items.map((i) => i.kindId))].map(async (k) => [k, await kindById(db, k)] as const)),
  ]);
  const kidIds = [...new Set(kids.map((k) => k.id))];
  const [seen, below] = await Promise.all([kidIds.length ? db.query<{ id: string }>(`select i.id from items i where i.id = any($1::text[]) and ${vis.sql}`, [kidIds, ...vis.params]) : Promise.resolve([]), partsTree(db, kids, 1)]);
  return { kids, seen: new Set(seen.map((r) => r.id)), below, toward, events, kinds: new Map(kinds), ups: new Map(ups.map((r) => [r.id, r])), siblings, weights };
}

/** The weights a goal's card checks: the shares beside it under each parent, itself among them, its parent's owner's `own` share among them once it is set (VAN-3105); and its owner's review weights for its year. */
function weightChecks(item: Pick<ItemState, 'labels' | 'links' | 'owner' | 'state'>, r: GoalReads): { weights: (number | undefined)[]; among: string }[] {
  const shares = item.links
    .filter((l) => l.rel === 'part-of')
    .map((l) => {
      const up = r.ups.get(l.target);
      const own = num(up?.labels['own']);
      return { weights: [...(own !== undefined ? [own] : []), ...r.siblings.filter((s) => s.parent === l.target).map(shareUnder)], among: `the shares under ${up?.key ?? 'its parent'}${own !== undefined ? ", its owner's own share among them" : ''}` };
    });
  const year = yearOf(item.labels);
  const mine = item.owner && year !== undefined && item.state !== DROPPED ? [{ weights: r.weights.get(ownerYearKey({ kind: item.owner.kind, id: item.owner.id, year })) ?? [], among: `its owner's review weights for ${year}, across every space,` }] : [];
  return [...shares, ...mine];
}

/** One goal as its card shows it. */
export async function goalOf(ctx: AppContext, p: Principal, item: ItemState, day: string = dayOf()): Promise<GoalView> {
  return (await goalsOf(ctx, p, [item], day)).get(item.id)!;
}

/** Goals as their cards show them, by id, read together: a page of goals costs the statements of one. */
export async function goalsOf(ctx: AppContext, p: Principal, items: readonly ItemState[], day: string = dayOf()): Promise<Map<string, GoalView>> {
  if (!items.length) return new Map();
  const r = await goalReads(ctx, p, items);
  return new Map(items.map((item) => [item.id, cardOf(item, r, day)]));
}

function cardOf(item: ItemState, r: GoalReads, day: string): GoalView {
  const labels = item.labels;
  const kids = r.kids.filter((k) => k.parent === item.id);
  const seen = r.seen;
  const kind = r.kinds.get(item.kindId);
  const below = r.below;
  const toward = r.toward.get(item.id)!;
  const children = kids.map((k) => {
    const parts = below.get(k.id) ?? { attested: 0 };
    const total = totalOf(parts);
    const share = shareUnder(k);
    return { key: k.key, title: k.title, state: k.state, workspace: k.workspace, ...(share !== undefined ? { share } : {}), ...(total !== undefined ? { progress: total } : {}), ...parts, ...(seen.has(k.id) ? {} : { closed: true as const }) };
  });
  // A child in a protected area the reader is not cleared for rolls up like any other, and is counted, never named (VAN-2035).
  const hidden = new Set(kids.filter((k) => k.area && !seen.has(k.id)).map((k) => k.key));
  const named = children.filter((c) => !hidden.has(c.key));
  const own = ownOf(labels, toward, item.owner !== null);
  const parts = partsOf(own, children.map((c) => ({ ...(c.attributed !== undefined ? { attributed: c.attributed } : {}), attested: c.attested, ...weightOf(c.share) })));
  const share = measureShare(labels);
  const basis = kids.length ? 'children' : share !== undefined ? 'measure' : own.attributed !== undefined ? 'toward' : 'none';
  const progress = totalOf(parts);
  const rolled = parts.rolled ? totalOf(parts.rolled) : undefined;
  const counts = r.events.filter((e) => e.item_id === item.id);
  const count = (type: string): { n: number; last?: string } => {
    const r = counts.find((x) => x.type === type);
    return { n: Number(r?.n ?? 0), ...(r?.last ? { last: new Date(r.last).toISOString() } : {}) };
  };
  const measures = count('measured');
  const attests = count('attested');
  const sure = confidenceOf(labels);
  const why = counts.find((x) => x.type === 'confidence')?.note;
  const under = kids.length ? [{ weights: [...(hasOwnSlot(own) && own.weight !== undefined ? [own.weight] : []), ...children.map((c) => c.share)], among: `the shares under ${item.key}${hasOwnSlot(own) && own.weight !== undefined ? ", its owner's own work among them" : ''}`, under: ` under ${item.key}` }] : [];
  const shares = under.map((s) => weightsText(s.weights, s.among, s.under)).find((x) => !!x);
  const weights = [...weightChecks(item, r).map((s) => ({ ...s, under: '' })), ...under]
    .map((s) => weightsText(s.weights, s.among, s.under))
    .filter((x): x is string => !!x)
    .join('; ') || undefined;
  const parents = parentsOf(item, r);
  const category = kind ? categoryText(labels, goalSettings(kind.definition)) : undefined;
  const period = periodOf(labels);
  const pace = paceIn(period, day);
  const text = (k: string): string | undefined => (typeof labels[k] === 'string' ? (labels[k] as string) : undefined);
  return {
    ...(progress !== undefined ? { progress } : {}),
    ...(parts.attributed !== undefined ? { attributed: parts.attributed } : {}),
    attested: parts.attested,
    basis,
    ...(kids.length && hasOwnSlot(own) ? { own: { ...(own.weight !== undefined ? { share: own.weight } : {}), ...(own.attributed !== undefined ? { progress: own.attributed } : {}) } } : {}),
    attestations: { count: attests.n, points: own.points, ...(attests.last ? { last: attests.last } : {}) },
    ...(sure ? { confidence: { ...sure, ...(why ? { note: why } : {}) } } : {}),
    measure: {
      ...(num(labels['baseline']) !== undefined ? { baseline: num(labels['baseline'])! } : {}),
      ...(num(labels['target']) !== undefined ? { target: num(labels['target'])! } : {}),
      ...(num(labels['current']) !== undefined ? { current: num(labels['current'])! } : {}),
      ...(text('unit') ? { unit: text('unit')! } : {}),
      ...(share !== undefined ? { share } : {}),
      how: labels['measure'] === 'source' ? 'source' : 'manual',
      ...(text('reads') ? { reads: text('reads')! } : {}),
      readings: measures.n,
      ...(measures.last ? { last: measures.last } : {}),
    },
    children: { total: children.length, closed: named.filter((c) => c.closed).length, ...(hidden.size ? { hidden: hidden.size } : {}), ...(rolled !== undefined ? { rolled } : {}), rows: named.slice(0, CHILDREN_MAX) },
    parents,
    toward,
    ...(weights ? { weights } : {}),
    ...(shares ? { shares } : {}),
    ...(category ? { category } : {}),
    ...(period ? { period } : {}),
    ...(pace !== undefined ? { pace } : {}),
    ...(isBehind(progress ?? 0, pace) ? { behind: true as const } : {}),
  };
}

/** A goal's two parts over time, on its tree as it stands now (goal-parts.ts), the newest `READINGS_MAX` points. */
export async function historyOf(db: Db, item: Pick<ItemState, 'id' | 'labels' | 'owner'>): Promise<PartsPoint[]> {
  const nodes = new Map<string, TreeNode>();
  const node = (id: string, labels: Readonly<Record<string, LabelValue>>, owned: boolean): { id: string; children: { id: string; weight?: number }[] } & Omit<TreeNode, 'id' | 'children'> => ({ id, baseline: num(labels['baseline']) ?? 0, target: num(labels['target']), own: num(labels['own']), owned, children: [] });
  const made = new Map([[item.id, node(item.id, item.labels, item.owner !== null)]]);
  let frontier = [item.id];
  for (let depth = 0; depth < DEPTH && frontier.length; depth++) {
    const rows = await childrenOf(db, frontier);
    frontier = [];
    for (const r of rows) {
      made.get(r.parent)?.children.push({ id: r.id, ...weightOf(shareUnder(r)) });
      if (!made.has(r.id)) {
        made.set(r.id, node(r.id, r.labels, r.owned));
        frontier.push(r.id);
      }
    }
  }
  const toward = await towardOf(db, [...made.keys()]);
  for (const [id, n] of made) nodes.set(id, { ...n, toward: towardShare(toward.get(id)!) });
  const events = await db.query<{ item_id: string; at: Date; type: 'measured' | 'attested'; data: { value?: number; points?: number } }>(
    `select item_id, at, type, data from item_events where item_id = any($1::text[]) and type in ('measured', 'attested') order by at, position limit ${HISTORY_EVENTS}`,
    [[...made.keys()]],
  );
  const replay = events.map((e) => ({ id: e.item_id, at: new Date(e.at).toISOString(), type: e.type, value: Number(e.type === 'measured' ? e.data.value : e.data.points) || 0 }));
  return partsHistory(item.id, nodes, replay, DEPTH).slice(-READINGS_MAX);
}

/** The most measures and attestations a history replays across a goal's tree. */
const HISTORY_EVENTS = 5000;

/**
 * The goals an item is part of, in the order it was linked to them, each
 * with its share. One in a protected area the reader is not cleared for is
 * left out: its line of sight counts it and never names it (VAN-2035).
 */
function parentsOf(item: Pick<ItemState, 'links'>, reads: GoalReads): ParentView[] {
  return item.links.filter((l) => l.rel === 'part-of').flatMap((l) => {
    const r = reads.ups.get(l.target);
    return r && !r.shut ? [{ key: r.key, title: r.title, workspace: r.workspace, ...(l.share !== undefined ? { share: l.share } : {}) }] : [];
  });
}

/** `<connector>:<entity>#<fact>`, as a goal's `reads` names a counted fact. */
const READS = /^([a-z0-9][a-z0-9-]*):([^#]+)#(.+)$/;

/** A `reads` value taken apart, or a refusal that says the form. */
export function parseReads(reads: string): { connector: string; entity: string; fact: string } {
  const m = READS.exec(reads.trim());
  if (!m) throw badRequest(`reads names a counted fact as <connector>:<entity>#<fact>, the entity as a bound box names it (catalog:svc-orders#open_incidents); got ${reads}`);
  return { connector: m[1]!, entity: `${m[1]}:${m[2]}`, fact: m[3]! };
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

/** A value with its unit. */
export const valueText = (v: number, unit: string | undefined): string => `${v.toLocaleString('en-US')}${unit ? ` ${unit}` : ''}`;

/** A goal's two parts in words: "80% (65% attributed by children, 15% attested)". */
export function partsText(g: Pick<GoalView, 'progress' | 'attributed' | 'attested' | 'basis'>): string {
  if (g.progress === undefined) return 'not measured yet';
  const by = g.attributed !== undefined ? `${pct(g.attributed)} attributed by ${g.basis}` : 'nothing attributed yet';
  return `${pct(g.progress)} (${by}, ${pct(g.attested)} attested)`;
}

/** A goal in one line, for its text and its outline; on a line of a list, only the shares under it, since the list says the rest once (VANW-907). */
export function goalText(g: GoalView, inList = false): string {
  const m = g.measure;
  const parts: string[] = [partsText(g)];
  if (g.pace !== undefined) parts.push(paceText(g.pace, g.behind === true));
  if (g.confidence) parts.push(confidenceText(g.confidence));
  if (m.target !== undefined) parts.push(`${m.current !== undefined ? valueText(m.current, m.unit) : 'no value yet'} toward ${valueText(m.target, m.unit)} from ${valueText(m.baseline ?? 0, m.unit)}${m.readings ? `, ${m.readings} measure${m.readings === 1 ? '' : 's'}, last ${m.last!.slice(0, 10)}` : ''}${m.how === 'source' ? `, read from ${m.reads ?? 'no source named'}` : ''}`);
  if (g.attestations.count) parts.push(`${g.attestations.count} attestation${g.attestations.count === 1 ? '' : 's'} by its owner, ${g.attestations.points} points in all, last ${g.attestations.last!.slice(0, 10)}`);
  if (g.children.total) parts.push(`${g.children.total} child goal${g.children.total === 1 ? '' : 's'}${g.children.hidden ? ` (${g.children.hidden} in a protected area, counted and not named)` : ''}${g.own ? `, its owner's own work ${g.own.progress !== undefined ? pct(g.own.progress) : 'not measured yet'}${g.own.share !== undefined ? ` at a share of ${g.own.share}` : ''}` : ''}${g.children.rolled !== undefined ? `, ${pct(g.children.rolled)} rolled up by share` : ''}`);
  if (g.toward.total) parts.push(`${g.toward.total} item${g.toward.total === 1 ? '' : 's'} toward it, ${g.toward.done} done`);
  if (g.parents.length) parts.push(`part of ${g.parents.map((x) => `${x.key}${x.share !== undefined ? ` (share ${x.share})` : ''}`).join(', ')}`);
  const weights = inList ? g.shares : g.weights;
  if (weights) parts.push(`weights: ${weights}`);
  if (g.category) parts.push(g.category);
  return parts.join('; ');
}

/** One change to a goal's parts: a measure's value, or an attestation's points, each with when, who, and why. */
export interface GoalReading {
  readonly position: number;
  readonly at: string;
  /** measured: `value` is the goal's value then. attested: `value` is the points its owner added. */
  readonly part: 'measured' | 'attested';
  readonly value: number;
  readonly note?: string;
  readonly from?: string;
  readonly actor: string | null;
  readonly agent: string | null;
}

/** A goal's measures and attestations, newest first, a page at a time. */
export async function readingsOf(db: Db, itemId: string, opts: { before?: number; limit?: number } = {}): Promise<{ rows: GoalReading[]; next?: number }> {
  const limit = Math.min(Math.max(1, opts.limit ?? 50), READINGS_MAX);
  const rows = await db.query<{ position: string; at: Date; type: 'measured' | 'attested'; data: { value?: number; points?: number; note?: string; from?: string }; actor_id: string | null; agent_id: string | null }>(
    `select position, at, type, data, actor_id, agent_id from item_events where item_id = $1 and type in ('measured', 'attested')${opts.before ? ' and position < $2' : ''} order by position desc limit ${limit}`,
    opts.before ? [itemId, opts.before] : [itemId],
  );
  const out = rows.map((r) => ({ position: Number(r.position), at: new Date(r.at).toISOString(), part: r.type, value: Number(r.type === 'measured' ? r.data.value : r.data.points) || 0, ...(r.data.note ? { note: r.data.note } : {}), ...(r.data.from ? { from: r.data.from } : {}), actor: r.actor_id, agent: r.agent_id }));
  const last = out[out.length - 1];
  return { rows: out, ...(rows.length === limit && last ? { next: last.position } : {}) };
}

/** The items that link toward a goal and the caller may see, done last; the rest are counted. */
export async function towardItems(ctx: AppContext, p: Principal, goalId: string, limit = 200): Promise<{ rows: { key: string; title: string; state: string; class: StateClass; workspace: string }[]; hidden: number }> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<{ key: string; title: string; state: string; class: StateClass; workspace: string; seen: boolean }>(
    `select i.key, i.title, i.state, i.class, w.slug as workspace, ${vis.sql} as seen
       from item_links l join items i on i.id = l.item_id join workspaces w on w.id = i.workspace_id
      where l.rel = 'toward' and l.target = $1 and i.org_id = $2
      order by (i.class = 'done') , (i.class = 'parked'), i.key`,
    [goalId, p.orgId, ...vis.params],
  );
  const seen = rows.filter((r) => r.seen);
  return { rows: seen.slice(0, limit).map(({ seen: _s, ...r }) => r), hidden: rows.length - seen.length };
}
