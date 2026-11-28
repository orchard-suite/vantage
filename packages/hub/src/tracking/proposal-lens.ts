/**
 * What a proposal does to the plan beyond its own lines (VAN-3028). A lens
 * reads the resolved changes and answers lines for the diff. The milestone
 * lens rolls up each milestone the changes reach, before and after, and
 * names those whose risk changes. The forecast lens runs the forecast on
 * the plan now and on the plan the changes leave, and names each
 * milestone and changed item whose range moves (VAN-3030).
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { isMilestone, rollupFrom, towardRows, type Rollup, type TowardRow, type WaitRow } from './milestone.ts';
import type { Resolved } from './proposal.ts';
import { computeForecast, openPlan } from '../forecast/plan.ts';
import type { Forecast, Plan, PlanItem } from '../forecast/simulate.ts';

export interface Lens {
  readonly name: string;
  read(ctx: AppContext, changes: readonly Resolved[]): Promise<string[]>;
}

const riskText = (r: Rollup): string => (r.atRisk.length ? `${r.status} (${r.atRisk.map((x) => `${x.key}: ${x.why}`).join('; ')})` : r.status);

/** The milestones the changes reach: those a changed item works toward, those a change links toward, and a milestone a change dates. */
async function reached(ctx: AppContext, changes: readonly Resolved[]): Promise<Map<string, { key: string; title: string; date: string | null }>> {
  const ids = new Set<string>();
  for (const r of changes) {
    const s = r.target?.item;
    if (!s) continue;
    s.links.filter((l) => l.rel === 'toward').forEach((l) => ids.add(l.target));
    if (r.change.do === 'link' && r.change.rel === 'toward' && r.linked) ids.add(r.linked);
    if (r.target && isMilestone(r.target.kind.definition)) ids.add(s.id);
  }
  const out = new Map<string, { key: string; title: string; date: string | null }>();
  for (const id of ids) {
    const m = await maybe<{ key: string; title: string; date: string | null }>(ctx.db, "select key, title, labels ->> 'date' as date from items where id = $1", [id]);
    if (m) out.set(id, m);
  }
  return out;
}

/** The rows a milestone rolls up once the changes land: new ends, drops, waits, and items linked toward it or away. */
async function after(ctx: AppContext, milestoneId: string, date: string | null, rows: readonly TowardRow[], waits: readonly WaitRow[], changes: readonly Resolved[]): Promise<{ date: string | null; rows: TowardRow[]; waits: WaitRow[] }> {
  let nextDate = date;
  let nextRows = rows.map((r) => ({ ...r }));
  let nextWaits = waits.map((w) => ({ ...w }));
  const endOf = async (id: string): Promise<{ key: string; end: string | null; class: TowardRow['class'] } | undefined> => maybe(ctx.db, "select key, labels ->> 'end' as end, class from items where id = $1", [id]);
  for (const r of changes) {
    const s = r.target?.item;
    if (!s) continue;
    const c = r.change;
    if (s.id === milestoneId && c.do === 'label' && c.label === 'date') nextDate = c.to === null ? null : String(c.to);
    if (c.do === 'label' && c.label === 'end') {
      const end = c.to === null ? null : String(c.to);
      nextRows = nextRows.map((x) => (x.id === s.id ? { ...x, end } : x));
      nextWaits = nextWaits.map((w) => (w.key === s.key ? { ...w, end } : w));
    }
    if (c.do === 'drop') nextRows = nextRows.map((x) => (x.id === s.id ? { ...x, class: 'parked' as const } : x));
    if (c.do === 'link' && c.rel === 'toward' && r.linked === milestoneId) {
      if (c.remove) nextRows = nextRows.filter((x) => x.id !== s.id);
      else if (!nextRows.some((x) => x.id === s.id)) nextRows.push({ id: s.id, key: s.key, class: s.class, end: typeof s.labels['end'] === 'string' ? s.labels['end'] : null });
    }
    if (c.do === 'link' && c.rel === 'waits-on' && r.linked) {
      const w = await endOf(r.linked);
      if (c.remove) nextWaits = nextWaits.filter((x) => !(x.item_id === s.id && x.key === w?.key));
      else if (w) nextWaits.push({ item_id: s.id, key: w.key, end: w.end });
    }
  }
  return { date: nextDate, rows: nextRows, waits: nextWaits };
}

/** Each milestone the changes reach whose risk they change: its status and its items at risk, before and after. */
export const milestoneLens: Lens = {
  name: 'milestones before and after',
  async read(ctx, changes) {
    const lines: string[] = [];
    for (const [id, m] of await reached(ctx, changes)) {
      const { rows, waits } = await towardRows(ctx.db, id);
      const before = rollupFrom(m.date, rows, waits);
      const next = await after(ctx, id, m.date, rows, waits, changes);
      const then = rollupFrom(next.date, next.rows, next.waits);
      if (riskText(before) === riskText(then)) continue;
      lines.push(`${m.key} ${m.title}: ${riskText(before)} → ${riskText(then)}`);
    }
    return lines;
  },
};

/** The plan the changes leave: dropped items gone, waits, parts, and toward links made or taken away, and new items at the end, owned by nobody. */
export function planAfter(plan: Plan, changes: readonly Resolved[]): Plan {
  let items: PlanItem[] = plan.items.map((x) => ({ ...x, waits: [...x.waits], parts: [...x.parts] }));
  let milestones = plan.milestones.map((m) => ({ ...m, toward: [...m.toward] }));
  const edit = (id: string, f: (x: PlanItem) => PlanItem): void => {
    items = items.map((x) => (x.id === id ? f(x) : x));
  };
  for (const r of changes) {
    const c = r.change;
    if (c.do === 'create' && r.kind) items.push({ id: `new:${c.id}`, key: `${c.id} (new)`, kind: r.kind.prefix, owner: null, class: 'not-started', waits: [], tickets: [], parts: [] });
    const s = r.target?.item;
    if (!s) continue;
    if (c.do === 'drop') {
      items = items.filter((x) => x.id !== s.id).map((x) => ({ ...x, waits: x.waits.filter((w) => w !== s.id), parts: x.parts.filter((w) => w !== s.id) }));
      milestones = milestones.map((m) => ({ ...m, toward: m.toward.filter((t) => t !== s.id) }));
    }
    if (c.do !== 'link' || !r.linked) continue;
    const to = r.linked;
    if (c.rel === 'waits-on') edit(s.id, (x) => ({ ...x, waits: c.remove ? x.waits.filter((w) => w !== to) : [...new Set([...x.waits, to])] }));
    if (c.rel === 'part-of') items = items.map((x) => (x.id === to ? { ...x, parts: c.remove ? x.parts.filter((y) => y !== s.id) : [...new Set([...x.parts, s.id])] } : c.remove ? x : { ...x, parts: x.parts.filter((y) => y !== s.id) }));
    if (c.rel === 'toward') milestones = milestones.map((m) => (m.id === to ? { ...m, toward: c.remove ? m.toward.filter((t) => t !== s.id) : [...new Set([...m.toward, s.id])] } : m));
  }
  return { ...plan, items, milestones };
}

const rangeText = (r: { p50: string | null; p85: string | null } | undefined): string => (r?.p50 && r.p85 ? `50% by ${r.p50}, 85% by ${r.p85}` : 'no forecast');

/** What the changes do to the forecast: each milestone and each changed item whose range moves, before and after. */
export function forecastLines(before: Forecast, after: Forecast, changed: ReadonlySet<string>): string[] {
  const lines: string[] = [];
  for (const [id, m] of Object.entries(before.milestones)) {
    const n = after.milestones[id];
    if (rangeText(m) === rangeText(n) && m.atRisk === n?.atRisk) continue;
    const risk = m.atRisk === n?.atRisk ? '' : n?.atRisk ? ', now at risk' : ', no longer at risk';
    lines.push(`${m.key}: ${rangeText(m)} → ${rangeText(n)}${risk}`);
  }
  for (const id of changed) {
    const a = before.items[id];
    const b = after.items[id];
    if (rangeText(a) !== rangeText(b)) lines.push(`${(a ?? b)?.key ?? id}: ${rangeText(a)} → ${b ? rangeText(b) : 'dropped'}`);
  }
  return lines;
}

/** The forecast before and after: the milestones and changed items whose range the changes move. */
export const forecastLens: Lens = {
  name: 'forecast before and after',
  async read(ctx, changes) {
    const orgId = changes.map((r) => r.target?.item.orgId ?? r.kind?.org_id).find((x): x is string => !!x);
    if (!orgId) return [];
    const plan = await openPlan(ctx.db, orgId);
    const now = new Date();
    const before = await computeForecast(ctx.db, orgId, now, plan);
    const after = await computeForecast(ctx.db, orgId, now, planAfter(plan, changes));
    return forecastLines(before, after, new Set(changes.flatMap((r) => (r.target ? [r.target.item.id] : []))));
  },
};

/** The lenses every proposal is read through, in order. */
export const proposalLenses: readonly Lens[] = [milestoneLens, forecastLens];
