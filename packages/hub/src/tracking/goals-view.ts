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

/** The years a workspace's goal kinds hold goals in: a goal's year, or each year its period reaches into. */
async function goalYears(ctx: AppContext, workspaceId: string, kindIds: readonly string[]): Promise<number[]> {
  const rows = await ctx.dbRead.query<{ y: number }>(
    `select distinct y from items i, lateral (
       select (i.labels ->> 'year')::int as y where jsonb_typeof(i.labels -> 'year') = 'number'
       union select generate_series(left(i.labels ->> 'start', 4)::int, left(i.labels ->> 'end', 4)::int) where i.labels ? 'start' and i.labels ? 'end'
     ) ys where i.workspace_id = $1 and i.kind_id = any($2::text[])`,
    [workspaceId, [...kindIds]],
  );
  return rows.map((r) => Number(r.y));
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
  const person = ws.owner ? await personGoals(ctx, p, ws.owner, year, ws.managed) : undefined;
  const kinds = (await kindsIn(ctx.db, p.orgId, [ws.id])).filter((k) => isGoal(k.definition));
  if (!kinds.length) return { workspace: ws.slug, year, kinds: [], goals: [], total: 0, years: otherYears([], year), ...(person ? { person } : {}) };
  const page = await find(ctx, p, { kinds: kinds.map((k) => k.address), workspaces: [ws.id], year, limit: VIEW_MAX });
  // The page found what the reader may see; its goals' states and cards are read together, never one goal at a time.
  const found = await itemsByKey(ctx.dbRead, p.orgId, page.rows.map((r) => r.key));
  const states = new Map((await statesByIds(ctx.dbRead, [...new Set(found.values())])).map((s) => [s.id, s]));
  const cards = await goalsOf(ctx, p, [...states.values()]);
  const flat = page.rows.flatMap((r) => {
    const item = states.get(found.get(r.key) ?? '');
    if (!item) return [];
    const parent = item.links.find((l) => l.rel === 'part-of')?.target;
    const w = r.labels['weight'];
    return [{ id: item.id, parent, row: { key: r.key, title: r.title, state: r.state, class: r.class, ...(r.owner ? { owner: r.owner } : {}), ...(typeof w === 'number' ? { weight: w } : {}), goal: cards.get(item.id)! } }];
  });
  const ids = new Set(flat.map((x) => x.id));
  const outside = [...new Set(flat.flatMap((x) => (x.parent && !ids.has(x.parent) ? [x.parent] : [])))];
  const keys = new Map(outside.length ? (await ctx.dbRead.query<{ id: string; key: string }>('select id, key from items where id = any($1::text[])', [outside])).map((r) => [r.id, r.key]) : []);
  const build = (parent: string | undefined): GoalRow[] =>
    flat
      .filter((x) => (parent === undefined ? !x.parent || !ids.has(x.parent) : x.parent === parent))
      .sort(heaviest)
      .map((x) => ({ ...x.row, ...(parent === undefined && x.parent ? { above: keys.get(x.parent) ?? 'another goal' } : {}), children: build(x.id) }));
  const goals = build(undefined);
  const years = otherYears(await goalYears(ctx, ws.id, kinds.map((k) => k.id)), year);
  return { workspace: ws.slug, year, kinds: kinds.map((k) => ({ address: k.address, name: k.name })), goals, total: page.total, years, ...(person ? { person } : {}) };
}

/**
 * The workspace a goals view reads: one the caller opens, or a direct
 * report's personal workspace, which their manager reads for its goals
 * alone (VAN-3108). `owner` is set for a personal workspace.
 */
async function goalsWorkspace(ctx: AppContext, p: Principal, slug: string): Promise<{ id: string; slug: string; owner?: string; managed: boolean }> {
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
