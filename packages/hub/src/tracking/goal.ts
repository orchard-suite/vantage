/**
 * Goals (VAN-3085). A goal is not work: it names a year or a period, a
 * weight among its siblings, a baseline and a target, and a measure. Its
 * progress is worked out on every read and never stored: the measure's
 * share of the way from baseline to target; with no measure, its children
 * rolled up by weight; with neither, the share of the items toward it that
 * are done. Only a `measured` event sets `current`, so its history is the
 * measure chart.
 */
import type { StateClass } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { rootOf, type KindDef } from './kinds.ts';
import { reachOf, visibleWhere } from './access.ts';
import type { ItemState, LabelValue } from './state.ts';

export function isGoal(def: Pick<KindDef, 'base' | 'root'>): boolean {
  return rootOf(def) === 'goal';
}

/** How deep a rollup reads children of children; a deeper tree rolls up as far as this. */
const DEPTH = 6;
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

export interface ChildView {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly workspace: string;
  readonly weight?: number;
  readonly progress?: number;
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
  /** 0 to 1, or undefined while nothing measures it. */
  readonly progress?: number;
  /** Where its progress comes from. */
  readonly basis: 'measure' | 'children' | 'toward' | 'none';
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
  readonly children: { readonly total: number; readonly hidden: number; readonly rolled?: number; readonly rows: readonly ChildView[] };
  /** The goals it is part of, the first its place in the tree, each with its share of that parent (VAN-3104). */
  readonly parents: readonly ParentView[];
  readonly toward: TowardView;
  /** Siblings whose weights do not sum to 100, in words; absent when they do or none has a weight. */
  readonly weights?: string;
  readonly period?: { readonly start: string; readonly end: string };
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

/**
 * Children rolled up by weight: each child's progress times its weight,
 * over the weights. With no child weighted, each counts the same. A child
 * nothing measures yet adds nothing and keeps its weight, so an unmeasured
 * child holds its parent down. A dropped child is out.
 */
export function rollupByWeight(children: readonly { readonly weight?: number | undefined; readonly progress?: number | undefined }[]): number | undefined {
  if (!children.length) return undefined;
  const weighted = children.some((c) => c.weight !== undefined);
  let sum = 0;
  let weights = 0;
  for (const c of children) {
    const w = weighted ? (c.weight ?? 0) : 1;
    weights += w;
    sum += w * (c.progress ?? 0);
  }
  return weights > 0 ? sum / weights : undefined;
}

/** Siblings' weights against 100: a warning in words, or undefined when they sum to 100 or none is weighted. */
export function weightsText(weights: readonly (number | undefined)[], among: string): string | undefined {
  const set = weights.filter((w): w is number => w !== undefined);
  if (!set.length) return undefined;
  const sum = Math.round(set.reduce((s, w) => s + w, 0) * 100) / 100;
  const unset = weights.length - set.length;
  if (sum === 100 && !unset) return undefined;
  return `${among} sum to ${sum}, not 100${unset ? `; ${unset} ha${unset === 1 ? 's' : 've'} no weight` : ''}`;
}

/** The share done of what links toward a goal. */
export function towardShare(t: TowardView): number | undefined {
  const live = t.total - t.counts.parked;
  return live > 0 ? t.done / live : undefined;
}

const DROPPED = 'dropped';
const GOAL_ROOT = "coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'goal'";

async function childrenOf(db: Db, ids: readonly string[]): Promise<(Omit<ChildRow, 'visible'> & { parent: string; workspace_id: string })[]> {
  if (!ids.length) return [];
  return db.query(
    `select i.id, i.key, i.title, i.state, i.class, i.labels, i.workspace_id, w.slug as workspace, l.target as parent, l.share
       from item_links l join items i on i.id = l.item_id join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where l.rel = 'part-of' and l.target = any($1::text[]) and ${GOAL_ROOT} and i.state <> '${DROPPED}'
      order by i.key`,
    [[...ids]],
  );
}

async function towardOf(db: Db, ids: readonly string[]): Promise<Map<string, TowardView>> {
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

/** Each goal's progress, read down its tree to `DEPTH`: by measure, else children by weight, else toward. */
async function progressOf(db: Db, goals: readonly { id: string; labels: Readonly<Record<string, LabelValue>> }[], depth = 0): Promise<Map<string, number | undefined>> {
  const out = new Map<string, number | undefined>();
  const unmeasured = goals.filter((g) => measureShare(g.labels) === undefined).map((g) => g.id);
  const kids = depth < DEPTH ? await childrenOf(db, unmeasured) : [];
  const below = await progressBelow(db, kids, depth);
  const toward = await towardOf(db, unmeasured);
  for (const g of goals) {
    const m = measureShare(g.labels);
    if (m !== undefined) {
      out.set(g.id, m);
      continue;
    }
    const mine = kids.filter((k) => k.parent === g.id).map((k) => ({ ...weightUnder(k), progress: below.get(k.id) }));
    out.set(g.id, rollupByWeight(mine) ?? towardShare(toward.get(g.id)!));
  }
  return out;
}

const progressBelow = (db: Db, kids: readonly { id: string; labels: Readonly<Record<string, LabelValue>> }[], depth: number): Promise<Map<string, number | undefined>> => (kids.length ? progressOf(db, kids, depth + 1) : Promise.resolve(new Map()));

/** A child's weight under one parent: its link's share of it, else its own weight (VAN-3104). */
const weightUnder = (k: { labels: Readonly<Record<string, LabelValue>>; share: number | null }): { weight?: number } => {
  const w = k.share !== null ? Number(k.share) : num(k.labels['weight']);
  return w === undefined ? {} : { weight: w };
};

/** The weights of a goal's siblings, itself among them: under each of its parents, by share, or its workspace's top goals of its kind for its year. */
async function siblingWeights(db: Db, item: Pick<ItemState, 'id' | 'kindId' | 'workspaceId' | 'labels' | 'links'>): Promise<{ weights: (number | undefined)[]; among: string }[]> {
  const parents = item.links.filter((l) => l.rel === 'part-of').map((l) => l.target);
  if (parents.length) {
    const rows = await childrenOf(db, parents);
    const keys = new Map((await db.query<{ id: string; key: string }>('select id, key from items where id = any($1::text[])', [parents])).map((r) => [r.id, r.key]));
    return parents.map((id) => ({ weights: rows.filter((r) => r.parent === id).map((r) => weightUnder(r).weight), among: `the weights of the goals under ${keys.get(id) ?? 'its parent'}` }));
  }
  const year = yearOf(item.labels);
  if (year === undefined) return [];
  const rows = await db.query<{ labels: Record<string, LabelValue> }>(
    `select i.labels from items i where i.kind_id = $1 and i.workspace_id = $2 and i.parent_id is null and i.state <> '${DROPPED}'
       and (i.labels ->> 'year' = $3 or (i.labels ->> 'start' <= $5 and i.labels ->> 'end' >= $4))`,
    [item.kindId, item.workspaceId, String(year), `${year}-01-01`, `${year}-12-31`],
  );
  return [{ weights: rows.map((r) => num(r.labels['weight'])), among: `the weights of this workspace's top goals for ${year}` }];
}

/** One goal as its card shows it. */
export async function goalOf(ctx: AppContext, p: Principal, item: ItemState): Promise<GoalView> {
  const db = ctx.dbRead;
  const labels = item.labels;
  const kids = await childrenOf(db, [item.id]);
  const vis = visibleWhere(await reachOf(ctx, p), 2);
  const seen = new Set(kids.length ? (await db.query<{ id: string }>(`select i.id from items i where i.id = any($1::text[]) and ${vis.sql}`, [kids.map((k) => k.id), ...vis.params])).map((r) => r.id) : []);
  const below = await progressBelow(db, kids, 0);
  const toward = (await towardOf(db, [item.id])).get(item.id)!;
  const children = kids.map((k) => ({ key: k.key, title: k.title, state: k.state, workspace: k.workspace, ...weightUnder(k), ...(below.get(k.id) !== undefined ? { progress: below.get(k.id)! } : {}), visible: seen.has(k.id) }));
  const rolled = rollupByWeight(children);
  const share = measureShare(labels);
  const tw = towardShare(toward);
  const basis = share !== undefined ? 'measure' : rolled !== undefined ? 'children' : tw !== undefined ? 'toward' : 'none';
  const progress = share ?? rolled ?? tw;
  const readings = await db.query<{ n: number; last: Date | null }>("select count(*)::int as n, max(at) as last from item_events where item_id = $1 and type = 'measured'", [item.id]);
  const weights = (await siblingWeights(db, item)).map((s) => weightsText(s.weights, s.among)).filter((x): x is string => !!x).join('; ') || undefined;
  const parents = await parentsOf(db, item);
  const period = periodOf(labels);
  const text = (k: string): string | undefined => (typeof labels[k] === 'string' ? (labels[k] as string) : undefined);
  return {
    ...(progress !== undefined ? { progress } : {}),
    basis,
    measure: {
      ...(num(labels['baseline']) !== undefined ? { baseline: num(labels['baseline'])! } : {}),
      ...(num(labels['target']) !== undefined ? { target: num(labels['target'])! } : {}),
      ...(num(labels['current']) !== undefined ? { current: num(labels['current'])! } : {}),
      ...(text('unit') ? { unit: text('unit')! } : {}),
      ...(share !== undefined ? { share } : {}),
      how: labels['measure'] === 'source' ? 'source' : 'manual',
      ...(text('reads') ? { reads: text('reads')! } : {}),
      readings: Number(readings[0]?.n ?? 0),
      ...(readings[0]?.last ? { last: new Date(readings[0].last).toISOString() } : {}),
    },
    children: { total: children.length, hidden: children.filter((c) => !c.visible).length, ...(rolled !== undefined ? { rolled } : {}), rows: children.filter((c) => c.visible).slice(0, CHILDREN_MAX).map(({ visible: _v, ...c }) => c) },
    parents,
    toward,
    ...(weights ? { weights } : {}),
    ...(period ? { period } : {}),
  };
}

/** The goals an item is part of, in the order it was linked to them, each with its share; one the caller may not see is left out by its key alone. */
async function parentsOf(db: Db, item: Pick<ItemState, 'links'>): Promise<ParentView[]> {
  const up = item.links.filter((l) => l.rel === 'part-of');
  if (!up.length) return [];
  const rows = new Map((await db.query<{ id: string; key: string; title: string; workspace: string }>('select i.id, i.key, i.title, w.slug as workspace from items i join workspaces w on w.id = i.workspace_id where i.id = any($1::text[])', [up.map((l) => l.target)])).map((r) => [r.id, r]));
  return up.flatMap((l) => {
    const r = rows.get(l.target);
    return r ? [{ key: r.key, title: r.title, workspace: r.workspace, ...(l.share !== undefined ? { share: l.share } : {}) }] : [];
  });
}

/** Goals' progress for a list of them, as the goals view shows each row. */
export async function progressFor(db: Db, goals: readonly { id: string; labels: Readonly<Record<string, LabelValue>> }[]): Promise<Map<string, number | undefined>> {
  return goals.length ? progressOf(db, goals) : new Map();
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

/** A goal in one line, for its text and its outline. */
export function goalText(g: GoalView): string {
  const m = g.measure;
  const parts: string[] = [g.progress !== undefined ? `${pct(g.progress)} by ${g.basis}` : 'not measured yet'];
  if (m.target !== undefined) parts.push(`${m.current !== undefined ? valueText(m.current, m.unit) : 'no value yet'} toward ${valueText(m.target, m.unit)} from ${valueText(m.baseline ?? 0, m.unit)}${m.readings ? `, ${m.readings} measure${m.readings === 1 ? '' : 's'}, last ${m.last!.slice(0, 10)}` : ''}${m.how === 'source' ? `, read from ${m.reads ?? 'no source named'}` : ''}`);
  if (g.children.total) parts.push(`${g.children.total} child goal${g.children.total === 1 ? '' : 's'}${g.children.rolled !== undefined ? `, ${pct(g.children.rolled)} rolled up by weight` : ''}`);
  if (g.toward.total) parts.push(`${g.toward.total} item${g.toward.total === 1 ? '' : 's'} toward it, ${g.toward.done} done`);
  if (g.parents.length) parts.push(`part of ${g.parents.map((x) => `${x.key}${x.share !== undefined ? ` (share ${x.share})` : ''}`).join(', ')}`);
  if (g.weights) parts.push(`weights: ${g.weights}`);
  return parts.join('; ');
}

/** A goal's measures, newest first, a page at a time: each value, when, who, and why. */
export async function readingsOf(db: Db, itemId: string, opts: { before?: number; limit?: number } = {}): Promise<{ rows: { position: number; at: string; value: number; note?: string; from?: string; actor: string | null; agent: string | null }[]; next?: number }> {
  const limit = Math.min(Math.max(1, opts.limit ?? 50), READINGS_MAX);
  const rows = await db.query<{ position: string; at: Date; data: { value: number; note?: string; from?: string }; actor_id: string | null; agent_id: string | null }>(
    `select position, at, data, actor_id, agent_id from item_events where item_id = $1 and type = 'measured'${opts.before ? ' and position < $2' : ''} order by position desc limit ${limit}`,
    opts.before ? [itemId, opts.before] : [itemId],
  );
  const out = rows.map((r) => ({ position: Number(r.position), at: new Date(r.at).toISOString(), value: r.data.value, ...(r.data.note ? { note: r.data.note } : {}), ...(r.data.from ? { from: r.data.from } : {}), actor: r.actor_id, agent: r.agent_id }));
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
