/**
 * The Goals place's heat map as its page draws it (VAN-5054 point 7): the
 * scopes of the cut's goals down, in the scope tree's order, and the
 * months of the year across. Each cell says, in color and in words, how
 * that scope's goals stood against their pace at the month's end, and
 * opens the table of that scope's goals.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { historyOf, periodOf } from '../tracking/goal.ts';
import { heatRows, type HeatMark } from '../tracking/goals-heat.ts';
import type { PlaceGoal } from '../tracking/goals-place.ts';
import { findItem } from '../tracking/access.ts';

/** A goal that serves no scope of the tree. */
const NO_SCOPE = '';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const MARK_WORDS: Record<HeatMark, string> = { ahead: 'ahead of pace', pace: 'on pace', behind: 'behind pace' };

export interface HeatCellView {
  readonly mark?: HeatMark;
  /** The goals' mean progress in the cell, as a person reads it: `42%`; empty for a month with none. */
  readonly text: string;
  /** The cell in a sentence, for its title and for a reader who cannot see the color. */
  readonly title: string;
}

export interface HeatRowView {
  readonly scope: string;
  readonly name: string;
  /** How deep in the scope tree it stands under the shallowest row, for its indent. */
  readonly depth: number;
  /** The table of this scope's goals; none for goals that serve no scope. */
  readonly href?: string;
  readonly cells: readonly HeatCellView[];
}

export interface PlaceHeat {
  readonly months: readonly string[];
  readonly rows: readonly HeatRowView[];
  /** What the map says, in words, for a reader who cannot see it. */
  readonly label: string;
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;

/** The heat map of a cut's goals; `scopeHref` is where a row's cells open. */
export async function goalsHeat(ctx: AppContext, p: Principal, goals: readonly PlaceGoal[], year: number, scopeHref: (scope: string) => string): Promise<PlaceHeat> {
  const keys = goals.map((g) => g.row.key);
  const served = new Map(
    keys.length
      ? (await ctx.dbRead.query<{ key: string; scope: string | null }>('select i.key, coalesce(i.scope, w.scope) as scope from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.key = any($2::text[])', [p.orgId, keys])).map((r) => [r.key, r.scope ?? NO_SCOPE])
      : [],
  );
  const read = await Promise.all(
    goals.map(async (g) => {
      const item = (await findItem(ctx, p, g.row.key)).item;
      return { scope: served.get(g.row.key) ?? NO_SCOPE, period: periodOf(g.row.labels), history: await historyOf(ctx.dbRead, item) };
    }),
  );
  const tree = await listScopes(ctx.dbRead, p.orgId, (await scopeSetting(ctx.dbRead, p.orgId)).source);
  const held = new Set(read.map((g) => g.scope));
  const depthOf = new Map<string, number>();
  for (const s of tree) depthOf.set(s.id, s.parent && depthOf.has(s.parent) ? depthOf.get(s.parent)! + 1 : 0);
  const shown = tree.filter((s) => held.has(s.id));
  const top = Math.min(...shown.map((s) => depthOf.get(s.id) ?? 0));
  const scopes = [...shown.map((s) => s.id), ...(held.has(NO_SCOPE) || [...held].some((id) => !depthOf.has(id)) ? [NO_SCOPE] : [])];
  // A goal whose scope the tree no longer holds counts with those that serve none.
  const goalsIn = read.map((g) => (depthOf.has(g.scope) ? g : { ...g, scope: NO_SCOPE }));
  const rows = heatRows(goalsIn, scopes, year, dayOf());
  const names = new Map(tree.map((s) => [s.id, s.name]));
  let behind = 0;
  const views = rows.map((r): HeatRowView => {
    const name = names.get(r.scope) ?? 'No area';
    return {
      scope: r.scope,
      name,
      depth: r.scope === NO_SCOPE ? 0 : (depthOf.get(r.scope) ?? 0) - top,
      ...(r.scope === NO_SCOPE ? {} : { href: scopeHref(r.scope) }),
      cells: r.cells.map((c): HeatCellView => {
        const month = MONTH_NAMES[c.month - 1]!;
        if (!c.mark || c.progress === undefined || c.pace === undefined) return { text: '', title: `${name}, ${month}: no goal ran` };
        if (c.mark === 'behind') behind++;
        return { mark: c.mark, text: pct(c.progress), title: `${name}, ${month}: ${c.goals === 1 ? '1 goal' : `${c.goals} goals`} at ${pct(c.progress)} against a pace of ${pct(c.pace)}, ${MARK_WORDS[c.mark]}${c.behind ? `; ${c.behind} behind` : ''}` };
      }),
    };
  });
  return { months: MONTH_NAMES, rows: views, label: `Goals for ${year} by area and month: ${views.length === 1 ? '1 area' : `${views.length} areas`}, ${behind === 1 ? '1 month' : `${behind} months`} behind pace` };
}
