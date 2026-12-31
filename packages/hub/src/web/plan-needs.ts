/** The unstarted work a plan needs from outside it, read as rows its page draws (plan-along.ts says what a start does with them). */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { needsOfPlan, type Along } from '../tracking/plan-along.ts';
import { needsOf } from '../tracking/plan-fit.ts';
import { pressIn } from '../tracking/start-asks.ts';
import type { AlongRow, PlanAlong } from './plan-along.ts';
import { barredOn, fitItem, label, ROW_SQL, rowsOf, type ItemRow } from './plan-page.ts';

export async function alongOf(ctx: AppContext, p: Principal, planId: string): Promise<PlanAlong | undefined> {
  const found = await needsOfPlan(ctx, p, planId);
  const all = [...found.along, ...found.aside];
  if (!all.length) return undefined;
  const vis = visibleWhere(await reachOf(ctx, p), 2);
  const items = await ctx.dbRead.query<ItemRow>(`${ROW_SQL} where i.id = any($1::text[]) and ${vis.sql}`, [all.map((x) => x.item.id), ...vis.params]);
  const needs = await needsOf(ctx, p, items.map(fitItem));
  const [rows, press] = await Promise.all([rowsOf(ctx, p, items, needs), pressIn(ctx, p, items.map((r) => r.workspace_id))]);
  const at = new Map(items.map((r, i) => [r.key, { r, row: rows[i]!, need: needs[i] }]));
  const draw = (x: Along): AlongRow[] => {
    const f = at.get(x.item.key);
    if (!f) return [];
    const tee = label(f.r.labels['size']);
    return [{ key: f.row.key, title: f.row.title, url: f.row.url, ...(f.row.type ? { type: f.row.type } : {}), ...(tee ? { tee } : {}), ...(typeof f.need === 'number' ? { minutes: Math.round(f.need * 60) } : {}), ...barredOn(press, f.r, p), ...(x.item.plan ? { plan: x.item.plan.title } : {}), behind: x.behind, holds: x.holds, after: x.after, epics: x.epics }];
  };
  const drawn = { rows: found.along.flatMap(draw), aside: found.aside.flatMap(draw) };
  return drawn.rows.length || drawn.aside.length ? drawn : undefined;
}
