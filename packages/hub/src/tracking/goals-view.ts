/**
 * A workspace's goals for one year (VAN-3085): every goal of its goal kinds
 * whose year or period reaches into it, nested under their parents where
 * the parent is in the same view, each with its progress and its owner's
 * review weight, the heaviest first. A personal workspace's view is also
 * its owner's goals in every workspace (VAN-3108), which their manager
 * reads too, read only. The API, the text space, and the hub's goals page
 * read the same view.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { dayOf } from '../day.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { itemsByKey } from './keys.ts';
import { statesByIds } from './store.ts';
import { goalsOf, isGoal, type GoalView } from './goal.ts';
import { managedWorkspace, personGoals, type PersonGoals } from './my-goals.ts';
import { kindsIn } from './kinds.ts';
import { find, type Row } from './read.ts';

/** The most goals one view reads; a workspace with more is narrowed by kind. */
export const VIEW_MAX = 200;

export interface GoalRow {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly class: Row['class'];
  readonly owner?: string;
  readonly weight?: number;
  /** Its parent's key when the parent is outside this view: another workspace's goal. */
  readonly above?: string;
  readonly goal: GoalView;
  /** The goals under it in this view. */
  readonly children: readonly GoalRow[];
}

export interface GoalsView {
  readonly workspace: string;
  readonly year: number;
  /** The goal kinds of the workspace, by address. */
  readonly kinds: readonly { readonly address: string; readonly name: string }[];
  readonly goals: readonly GoalRow[];
  readonly total: number;
  /** On a personal workspace: its owner's goals for the year, in every workspace (VAN-3108). */
  readonly person?: PersonGoals;
  /** The other years a reader may turn to: each year the workspace holds goals in, and this year and next, to plan ahead. */
  readonly years: readonly number[];
}

/** The years each workspace's own goal kinds hold goals in: a goal's year, or each year its period reaches into. */
async function goalYears(ctx: AppContext, kindIds: readonly string[]): Promise<Map<string, number[]>> {
  const rows = kindIds.length
    ? await ctx.dbRead.query<{ ws: string; y: number }>(
        `select distinct i.workspace_id as ws, y from items i, lateral (
           select (i.labels ->> 'year')::int as y where jsonb_typeof(i.labels -> 'year') = 'number'
           union select generate_series(left(i.labels ->> 'start', 4)::int, left(i.labels ->> 'end', 4)::int) where i.labels ? 'start' and i.labels ? 'end'
         ) ys where i.kind_id = any($1::text[]) and exists (select 1 from item_kinds k where k.id = i.kind_id and k.workspace_id = i.workspace_id)`,
        [[...kindIds]],
      )
    : [];
  const out = new Map<string, number[]>();
  for (const r of rows) out.set(r.ws, [...(out.get(r.ws) ?? []), Number(r.y)]);
  return out;
}

/** The years to offer beside `year`: those that hold goals, and this year and next, in order. */
export function otherYears(held: readonly number[], year: number, now = Number(dayOf().slice(0, 4))): number[] {
  return [...new Set([...held, now, now + 1])].filter((y) => y !== year).sort((a, b) => a - b);
}

/** The heaviest goal first, then in the order they were made. */
const heaviest = (a: { row: { key: string; weight?: number } }, b: { row: { key: string; weight?: number } }): number => (b.row.weight ?? -1) - (a.row.weight ?? -1) || Number(a.row.key.slice(a.row.key.lastIndexOf('-') + 1)) - Number(b.row.key.slice(b.row.key.lastIndexOf('-') + 1));

export async function goalsView(ctx: AppContext, p: Principal, slug: string, year: number): Promise<GoalsView> {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw badRequest('a year is four digits, 2000 to 2100');
  const ws = await goalsWorkspace(ctx, p, slug);
  return (await goalsViewsOf(ctx, p, [ws], year)).get(ws.id)!;
}

/** A workspace a goals view reads: `owner` is set for a personal workspace, `managed` when the reader reads it as its owner's manager. */
export interface GoalsSpace {
  readonly id: string;
  readonly slug: string;
  readonly owner?: string;
  readonly managed: boolean;
}

/**
 * Several workspaces' goals for one year, each as its own view, read
 * together: their kinds, their goals, and each goal's card. While they fit
 * in one view's page they are found once and shared out, in the order the
 * page keeps.
 */
export async function goalsViewsOf(ctx: AppContext, p: Principal, spaces: readonly GoalsSpace[], year: number): Promise<Map<string, GoalsView>> {
  const ids = [...new Set(spaces.map((w) => w.id))];
  const [persons, allKinds] = await Promise.all([
    Promise.all(spaces.map(async (w) => [w.id, w.owner ? await personGoals(ctx, p, w.owner, year, w.managed) : undefined] as const)).then((x) => new Map(x)),
    ids.length ? kindsIn(ctx.db, p.orgId, ids) : Promise.resolve([]),
  ]);
  const kinds = allKinds.filter((k) => isGoal(k.definition));
  const kindsOf = (id: string) => kinds.filter((k) => k.workspace_id === id);
  const holding = spaces.filter((w) => kindsOf(w.id).length);
  const query = (of: readonly GoalsSpace[]) => find(ctx, p, { kinds: [...new Set(of.flatMap((w) => kindsOf(w.id).map((k) => k.address)))], workspaces: of.map((w) => w.id), year, limit: VIEW_MAX });
  const pages = new Map<string, { rows: Row[]; total: number }>();
  if (holding.length) {
    const all = await query(holding);
    if (all.total <= VIEW_MAX || holding.length === 1) {
      for (const w of holding) {
        const rows = all.rows.filter((r) => r.workspace === w.slug);
        pages.set(w.id, { rows, total: holding.length === 1 ? all.total : rows.length });
      }
    } else for (const [w, pg] of await Promise.all(holding.map(async (w) => [w, await query([w])] as const))) pages.set(w.id, pg);
  }
  // The pages found what the reader may see; their goals' states and cards are read together, never one goal at a time.
  const keyed = [...pages.values()].flatMap((pg) => pg.rows.map((r) => r.key));
  const [found, years] = await Promise.all([keyed.length ? itemsByKey(ctx.dbRead, p.orgId, keyed) : Promise.resolve(new Map<string, string>()), goalYears(ctx, kinds.map((k) => k.id))]);
  const states = new Map((found.size ? await statesByIds(ctx.dbRead, [...new Set(found.values())]) : []).map((s) => [s.id, s]));
  const cards = await goalsOf(ctx, p, [...states.values()]);
  const flats = new Map(
    [...pages].map(([id, pg]) => [
      id,
      pg.rows.flatMap((r) => {
        const item = states.get(found.get(r.key) ?? '');
        if (!item) return [];
        const parent = item.links.find((l) => l.rel === 'part-of')?.target;
        const w = r.labels['weight'];
        return [{ id: item.id, parent, row: { key: r.key, title: r.title, state: r.state, class: r.class, ...(r.owner ? { owner: r.owner } : {}), ...(typeof w === 'number' ? { weight: w } : {}), goal: cards.get(item.id)! } }];
      }),
    ]),
  );
  const outside = [...new Set([...flats.values()].flatMap((flat) => { const here = new Set(flat.map((x) => x.id)); return flat.flatMap((x) => (x.parent && !here.has(x.parent) ? [x.parent] : [])); }))];
  const keys = new Map(outside.length ? (await ctx.dbRead.query<{ id: string; key: string }>('select id, key from items where id = any($1::text[])', [outside])).map((r) => [r.id, r.key]) : []);
  return new Map(
    spaces.map((ws) => {
      const person = persons.get(ws.id);
      const own = kindsOf(ws.id);
      if (!own.length) return [ws.id, { workspace: ws.slug, year, kinds: [], goals: [], total: 0, years: otherYears([], year), ...(person ? { person } : {}) }];
      const flat = flats.get(ws.id) ?? [];
      const here = new Set(flat.map((x) => x.id));
      const build = (parent: string | undefined): GoalRow[] =>
        flat
          .filter((x) => (parent === undefined ? !x.parent || !here.has(x.parent) : x.parent === parent))
          .sort(heaviest)
          .map((x) => ({ ...x.row, ...(parent === undefined && x.parent ? { above: keys.get(x.parent) ?? 'another goal' } : {}), children: build(x.id) }));
      return [ws.id, { workspace: ws.slug, year, kinds: own.map((k) => ({ address: k.address, name: k.name })), goals: build(undefined), total: pages.get(ws.id)?.total ?? 0, years: otherYears(years.get(ws.id) ?? [], year), ...(person ? { person } : {}) }];
    }),
  );
}

/**
 * The workspace a goals view reads: one the caller opens, or a direct
 * report's personal workspace, which their manager reads for its goals
 * alone (VAN-3108). `owner` is set for a personal workspace.
 */
export async function goalsWorkspace(ctx: AppContext, p: Principal, slug: string): Promise<GoalsSpace> {
  try {
    const ws = await workspaceAt(ctx, p, slug, 'viewer');
    return { id: ws.id, slug: ws.slug, ...(ws.kind === 'personal' && ws.owner_user_id ? { owner: ws.owner_user_id } : {}), managed: false };
  } catch (err) {
    if (!(err instanceof HttpError) || (err.status !== 404 && err.status !== 403)) throw err;
    const m = await managedWorkspace(ctx, p, slug);
    if (!m) throw err;
    return { id: m.id, slug: m.slug, owner: m.owner, managed: true };
  }
}
