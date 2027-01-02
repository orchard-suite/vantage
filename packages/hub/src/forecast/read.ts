/**
 * Forecasts as an agent and a page read them (VAN-3030): a line on an
 * item's card, the `#forecast` part of an item or a milestone, and a
 * kind's `#flow` and `#critical-path`. A key the caller may not see is
 * named only as an item they may not see.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere, type Found } from '../tracking/access.ts';
import { rootOf, type KindDef, type KindRow } from '../tracking/kinds.ts';
import { waitsOnPerson, waitsOnProof } from '../tracking/worked.ts';
import { hasDeliveryPath } from '../tracking/delivery.ts';
import type { ItemState } from '../tracking/state.ts';
import { FLOW_WINDOW_DAYS, measureFlow } from './flow.ts';
import { flowDays, flowLogs, forecastOf } from './plan.ts';
import { NOT_WORK } from './not-work.ts';
import { holdOf, holdText, type Hold } from './holds.ts';
import type { Forecast, ItemForecast, MilestoneForecast, PathStep } from './simulate.ts';
import { basisSentence, flowText, itemForecastPart, itemForecastText, milestoneForecastPart, milestoneForecastText, basisNames, teamPace } from './text.ts';

const HIDDEN = 'an item you may not see';

/** Whether an item of this kind is work a forecast finishes. */
export const forecastsWork = (def: Pick<KindDef, 'base' | 'root'>): boolean => !(NOT_WORK as readonly string[]).includes(rootOf(def) ?? '');

/** The keys among these the caller may see. */
async function visible(ctx: AppContext, p: Principal, keys: readonly string[]): Promise<Set<string>> {
  const want = [...new Set(keys)];
  if (!want.length) return new Set();
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<{ key: string }>(`select i.key from items i where i.org_id = $1 and i.key = any($2::text[]) and ${vis.sql}`, [p.orgId, want, ...vis.params]);
  return new Set(rows.map((r) => r.key));
}

const hide = (keys: readonly string[], seen: ReadonlySet<string>): string[] => keys.map((k) => (seen.has(k) ? k : HIDDEN));
const hideSteps = (steps: readonly PathStep[], seen: ReadonlySet<string>): PathStep[] => steps.map((s) => (seen.has(s.key) ? s : { ...s, key: HIDDEN }));

async function seenItem(ctx: AppContext, p: Principal, f: ItemForecast): Promise<ItemForecast> {
  const seen = await visible(ctx, p, [...f.waits, ...(f.line?.key ? [f.line.key] : [])]);
  const line = f.line ? { ...(f.line.key ? { key: seen.has(f.line.key) ? f.line.key : HIDDEN } : {}), running: f.line.running } : undefined;
  return { ...f, waits: hide(f.waits, seen), ...(line ? { line } : {}) };
}

async function seenMilestone(ctx: AppContext, p: Principal, m: MilestoneForecast): Promise<MilestoneForecast> {
  const seen = await visible(ctx, p, [...m.path, ...m.slack].map((s) => s.key).concat(m.unforecast));
  return { ...m, path: hideSteps(m.path, seen), slack: hideSteps(m.slack, seen), unforecast: hide(m.unforecast, seen) };
}

/** An item the forecast waits on, as its page names it; a key the reader may not see comes without a title. */
export interface Waited {
  readonly key: string;
  readonly title?: string;
  readonly class?: ItemState['class'];
}

/** One team that works on a parent: how many open parts it has, and what its pace rests on. */
export interface TeamOutlook {
  readonly scope: string;
  readonly parts: number;
  readonly pace: string;
}

/** An open item's forecast as its page says it: the two dates, where they come from, and what it waits on. */
export interface Outlook {
  readonly p50: string;
  readonly p85: string;
  readonly basis: string;
  /** How often 85 percent dates of its scope and kind held, and why they miss when they miss too often (VAN-3055). */
  readonly holds?: string;
  /** Whether it finishes with its last open part, rather than from measured flow. */
  readonly fromParts: boolean;
  /** Finishing with its parts: each team that works on them, and what its pace rests on (VAN-3050). */
  readonly teams?: readonly TeamOutlook[];
  /** Its line in the lineup runs nothing yet, so the range counts from an order today (VAN-3182). */
  readonly notHandedOut?: true;
  readonly waits: readonly Waited[];
}

async function outlookOf(ctx: AppContext, p: Principal, f: ItemForecast, names: ReadonlyMap<string, string>, hold: Hold | undefined): Promise<Outlook> {
  const keys = f.waits.filter((k) => k !== HIDDEN);
  const rows = keys.length ? await ctx.dbRead.query<{ key: string; title: string; class: ItemState['class'] }>('select key, title, class from items where org_id = $1 and key = any($2::text[])', [p.orgId, keys]) : [];
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return { p50: f.p50, p85: f.p85, basis: basisSentence(f.basis, names), holds: holdText(hold), fromParts: f.basis.group === 'parts', ...(f.teams ? { teams: f.teams.map((t) => ({ scope: t.scope, parts: t.parts, pace: teamPace(t) })) } : {}), ...(f.line && !f.line.running ? { notHandedOut: true as const } : {}), waits: f.waits.map((k) => byKey.get(k) ?? { key: k }) };
}

/** What an item's card says of its forecast: a line for open work and for an open milestone, the range a milestone's rollup weighs, and an open item's outlook. */
export async function cardForecast(ctx: AppContext, p: Principal, item: ItemState, def: KindDef): Promise<{ line?: string; range?: { p50: string; p85: string }; outlook?: Outlook }> {
  if (item.class === 'done' || item.class === 'parked') return {};
  const fc = await forecastOf(ctx.db, item.orgId);
  if (rootOf(def) === 'milestone') {
    const m = fc.milestones[item.id];
    if (!m) return {};
    return { line: milestoneForecastText(await seenMilestone(ctx, p, m), holdOf(fc, m)), ...(m.p50 && m.p85 ? { range: { p50: m.p50, p85: m.p85 } } : {}) };
  }
  const f = fc.items[item.id];
  if (!f || !forecastsWork(def)) return {};
  const seen = await seenItem(ctx, p, f);
  const names = await basisNames(ctx.db, item.orgId, f);
  const hold = holdOf(fc, f);
  return { line: itemForecastText(seen, names, hold), outlook: await outlookOf(ctx, p, seen, names, hold) };
}

/** Why an open item has no forecast. */
function whyNone(fc: Forecast, item: ItemState, def: KindDef): string {
  if (item.class === 'done' || item.class === 'parked') return `it is ${item.state}`;
  if (!forecastsWork(def)) return `a ${rootOf(def)} is not work a lane finishes`;
  if (waitsOnProof(def, item.state)) return `it is ${item.state} and waits only on its proof, which is not work a lane does; ${hasDeliveryPath(def) ? 'the evidence its delivery path names moves it on' : 'a release that carries all its commits ships it'}`;
  if (waitsOnPerson(def, item.state)) return `it is ${item.state} and waits on a person's approval, which is not work a lane does`;
  return fc.unforecast.includes(item.key) ? 'nothing like it finished in the window, or it waits on an item that has no forecast' : 'it is not in the open plan';
}

/** The `#forecast` part of an item or a milestone. */
export async function forecastPart(ctx: AppContext, p: Principal, f: Found): Promise<string> {
  const fc = await forecastOf(ctx.db, f.item.orgId);
  const def = f.kind.definition;
  if (rootOf(def) === 'milestone') {
    const m = fc.milestones[f.item.id];
    return milestoneForecastPart(f.item.key, m ? await seenMilestone(ctx, p, m) : undefined, holdOf(fc, m));
  }
  const x = fc.items[f.item.id];
  return itemForecastPart(f.item.key, x ? await seenItem(ctx, p, x) : undefined, await basisNames(ctx.db, f.item.orgId, x), whyNone(fc, f.item, def), holdOf(fc, x));
}

/** A kind's flow, measured on its items alone, by owner and agent. */
export async function kindFlow(ctx: AppContext, kind: KindRow, now = new Date()): Promise<string> {
  const logs = (await flowLogs(ctx.db, kind.org_id, now)).filter((l) => l.kind === kind.address);
  return flowText(ctx.db, kind.address, measureFlow(logs, now.toISOString(), FLOW_WINDOW_DAYS, await flowDays(ctx.db, kind.org_id, now)));
}

/** The critical path to each open milestone the caller may see that a kind's items work toward, or each of the kind's own milestones. */
export async function kindCriticalPath(ctx: AppContext, p: Principal, kind: KindRow): Promise<string> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const own = rootOf(kind.definition) === 'milestone';
  const rows = await ctx.dbRead.query<{ id: string; key: string; title: string }>(
    own
      ? `select i.id, i.key, i.title from items i where i.org_id = $1 and i.kind_id = $2 and i.class in ('not-started', 'in-progress') and ${vis.sql} order by i.key`
      : `select distinct i.id, i.key, i.title from item_links l join items s on s.id = l.item_id join items i on i.id = l.target where l.rel = 'toward' and s.org_id = $1 and s.kind_id = $2 and i.class in ('not-started', 'in-progress') and ${vis.sql} order by i.key`,
    [p.orgId, kind.id, ...vis.params],
  );
  if (!rows.length) return `${kind.address}: ${own ? 'no open milestone of this kind' : 'no item of this kind links toward an open milestone'}; a critical path runs to a milestone through waits-on links`;
  const fc = await forecastOf(ctx.db, p.orgId);
  const out: string[] = [];
  for (const r of rows.slice(0, 10)) {
    const m = fc.milestones[r.id];
    out.push(m ? milestoneForecastPart(`${r.key} ${r.title}`, await seenMilestone(ctx, p, m), holdOf(fc, m)) : `${r.key} ${r.title}: no forecast`);
  }
  if (rows.length > 10) out.push(`${rows.length - 10} more milestones. more: vantage_read <milestone key>#forecast`);
  return out.join('\n\n');
}
