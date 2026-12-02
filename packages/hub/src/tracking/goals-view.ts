/**
 * A workspace's goals for one year (VAN-3085): every goal of its goal kinds
 * whose year or period reaches into it, nested under their parents where
 * the parent is in the same view, each with its progress, its weight, and
 * the weights of its siblings, the heaviest first. The API and the hub's goals page read the
 * same view.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { dayOf } from '../day.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { findItem } from './access.ts';
import { goalOf, isGoal, weightsText, type GoalView } from './goal.ts';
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
  /** The goal kinds of the workspace, by prefix. */
  readonly kinds: readonly { readonly prefix: string; readonly name: string }[];
  readonly goals: readonly GoalRow[];
  readonly total: number;
  /** The top goals' weights against 100, in words, when they miss it. */
  readonly weights?: string;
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
  const ws = await workspaceAt(ctx, p, slug, 'viewer');
  const kinds = (await kindsIn(ctx.db, p.orgId, [ws.id])).filter((k) => isGoal(k.definition));
  if (!kinds.length) return { workspace: slug, year, kinds: [], goals: [], total: 0, years: otherYears([], year) };
  const page = await find(ctx, p, { kinds: kinds.map((k) => k.prefix), workspaces: [ws.id], year, limit: VIEW_MAX });
  const flat = await Promise.all(
    page.rows.map(async (r) => {
      const f = await findItem(ctx, p, r.key);
      const parent = f.item.links.find((l) => l.rel === 'part-of')?.target;
      const w = r.labels['weight'];
      return { id: f.item.id, parent, row: { key: r.key, title: r.title, state: r.state, class: r.class, ...(r.owner ? { owner: r.owner } : {}), ...(typeof w === 'number' ? { weight: w } : {}), goal: await goalOf(ctx, p, f.item) } };
    }),
  );
  const ids = new Set(flat.map((x) => x.id));
  const keyOf = async (id: string): Promise<string> => (await ctx.db.query<{ key: string }>('select key from items where id = $1', [id]))[0]?.key ?? 'another goal';
  const build = async (parent: string | undefined): Promise<GoalRow[]> =>
    Promise.all(
      flat
        .filter((x) => (parent === undefined ? !x.parent || !ids.has(x.parent) : x.parent === parent))
        .sort(heaviest)
        .map(async (x) => ({ ...x.row, ...(parent === undefined && x.parent ? { above: await keyOf(x.parent) } : {}), children: await build(x.id) })),
    );
  const goals = await build(undefined);
  const top = goals.filter((g) => !g.above && g.state !== 'dropped');
  const weights = weightsText(top.map((g) => g.weight), `the weights of this workspace's top goals for ${year}`);
  const years = otherYears(await goalYears(ctx, ws.id, kinds.map((k) => k.id)), year);
  return { workspace: slug, year, kinds: kinds.map((k) => ({ prefix: k.prefix, name: k.name })), goals, total: page.total, ...(weights ? { weights } : {}), years };
}
