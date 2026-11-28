/**
 * What a proposal does to the plan beyond its own lines (VAN-3028). A lens
 * reads the resolved changes and answers lines for the diff. The milestone
 * lens rolls up each milestone the changes reach, before and after, and
 * names those whose risk changes. A forecast joins as another lens.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { isMilestone, rollupFrom, towardRows, type Rollup, type TowardRow, type WaitRow } from './milestone.ts';
import type { Resolved } from './proposal.ts';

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

/** The lenses every proposal is read through, in order. */
export const proposalLenses: readonly Lens[] = [milestoneLens];
