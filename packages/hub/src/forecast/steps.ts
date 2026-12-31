/**
 * Repeat work forecasts from its own past (VAN-0007). A stamped plan's
 * parts link `came-from` the parts they copy, so each part sits on a line
 * of copies that began with one item: every item on that line is the same
 * step run again. A step's finished runs are its cycle times, and a part
 * of a stamped plan forecasts from them once there are enough. A line
 * follows only links between items of one kind; an insight or a proposal
 * an item came from starts no line.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import type { Found } from '../tracking/access.ts';
import { neighboursOf } from '../tracking/neighbours.ts';
import { planUnder } from '../tracking/stamp.ts';
import { cycleOf, spreadOf, type FlowEvent, type Spread } from './flow.ts';
import { STEP_MIN } from './simulate.ts';

/** How far back a step's runs count, in days: repeat work may come round once a quarter or once a year. */
export const STEP_DAYS = 365;
const DAY = 86_400_000;

/** When an event happened: a move made from proof, when its proof landed (VAN-3057). */
export const EVENT_AT = "least(e.at, coalesce((e.data ->> 'proven')::timestamptz, e.at))";

/** Every item on a line of copies, by id, with the id of the item the line began from. */
export async function linesOf(db: Db, orgId: string): Promise<Map<string, string>> {
  const rows = await db.query<{ id: string; origin: string }>(
    `with recursive line (id, origin, depth) as (
       select i.id, i.id, 0 from items i
        where i.org_id = $1
          and exists (select 1 from item_links l join items c on c.id = l.item_id where l.target = i.id and l.rel = 'came-from' and c.kind_id = i.kind_id)
          and not exists (select 1 from item_links l join items s on s.id = l.target where l.item_id = i.id and l.rel = 'came-from' and s.kind_id = i.kind_id)
       union all
       select c.id, line.origin, line.depth + 1 from line join items s on s.id = line.id join item_links l on l.target = line.id and l.rel = 'came-from' join items c on c.id = l.item_id
        where c.kind_id = s.kind_id and line.depth < 100
     ) select distinct id, origin from line`,
    [orgId],
  );
  return new Map(rows.map((r) => [r.id, r.origin]));
}

/** One finished run of a step: the id its line began from, and when the run started and ended. */
export interface StepRun {
  readonly origin: string;
  readonly start: number;
  readonly end: number;
}

/** Every finished run of every step. */
export async function stepRuns(db: Db, lines: ReadonlyMap<string, string>): Promise<StepRun[]> {
  if (!lines.size) return [];
  const rows = await db.query<{ item_id: string; type: FlowEvent['type']; at: Date; class: FlowEvent['class'] | null }>(
    `select e.item_id, e.type, ${EVENT_AT} as at, e.data ->> 'class' as class from item_events e join items i on i.id = e.item_id
      where i.id = any($1::text[]) and i.class = 'done' and e.type in ('created', 'moved') order by e.item_id, e.position`,
    [[...lines.keys()]],
  );
  const logs = new Map<string, FlowEvent[]>();
  for (const r of rows) (logs.get(r.item_id) ?? logs.set(r.item_id, []).get(r.item_id)!).push({ at: new Date(r.at).toISOString(), type: r.type, ...(r.class ? { class: r.class } : {}) });
  return [...logs].flatMap(([id, events]) => {
    const c = cycleOf(events);
    return c?.start ? [{ origin: lines.get(id)!, start: Date.parse(c.start), end: Date.parse(c.end) }] : [];
  });
}

/** Each step's runs that ended in the STEP_DAYS up to a moment, as cycle times in days, smallest first, by the id its line began from. */
export function stepTimesAt(runs: readonly StepRun[], at: Date): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const r of runs) {
    if (r.end > at.getTime() || r.end < at.getTime() - STEP_DAYS * DAY) continue;
    (out.get(r.origin) ?? out.set(r.origin, []).get(r.origin)!).push(Math.round(((r.end - r.start) / DAY) * 10) / 10);
  }
  for (const v of out.values()) v.sort((a, b) => a - b);
  return out;
}

/** Each step's finished runs in the last STEP_DAYS, as cycle times in days, smallest first, by the id its line began from. */
export const stepTimes = async (db: Db, lines: ReadonlyMap<string, string>, now = new Date()): Promise<Map<string, number[]>> => stepTimesAt(await stepRuns(db, lines), now);

/** One step of a plan, with how long its finished runs took. */
export interface StepRow {
  readonly key: string;
  readonly title: string;
  readonly runs: number;
  readonly cycle: Spread | null;
}

/** How long each step of a plan has taken across its copies: the plan and its parts in order. Undefined when nothing was copied from it and it is no copy. */
export interface Steps {
  readonly key: string;
  readonly copies: number;
  readonly rows: readonly StepRow[];
  readonly hidden: number;
}

/** The steps of the plan under an item, each with its runs; undefined for an item on no line of copies. */
export async function stepsOf(ctx: AppContext, p: Principal, f: Found): Promise<Steps | undefined> {
  // An item that came from nothing, and that nothing came from, is on no line: its own links and the items around it say so with no read (neighbours.ts).
  const came = (l: { readonly rel: string }): boolean => l.rel === 'came-from';
  if (!f.item.links.some(came) && !(await neighboursOf(ctx, p, f.item)).into.some(came)) return undefined;
  // Most items are on no line; one look at their own links says so before the organization's lines are read.
  const near = await ctx.db.query("select 1 from item_links l join items a on a.id = l.item_id join items b on b.id = l.target where l.rel = 'came-from' and (l.item_id = $1 or l.target = $1) and a.kind_id = b.kind_id limit 1", [f.item.id]);
  if (!near.length) return undefined;
  const lines = await linesOf(ctx.db, f.item.orgId);
  const origin = lines.get(f.item.id);
  if (!origin) return undefined;
  const { nodes, hidden } = await planUnder(ctx, p, f);
  const times = await stepTimes(ctx.db, lines);
  const copies = [...lines.values()].filter((o) => o === origin).length - 1;
  const rows = nodes.map(({ f: n }) => {
    const t = times.get(lines.get(n.item.id) ?? n.item.id) ?? [];
    return { key: n.item.key, title: n.item.title, runs: t.length, cycle: t.length ? spreadOf(t) : null };
  });
  return { key: f.item.key, copies, rows, hidden };
}

/** The `#steps` part: each step's runs and cycle time, in plan order. */
export function stepsText(key: string, s: Steps | undefined): string {
  if (!s) return `${key} is on no line of copies: nothing was stamped from it, and it was stamped from nothing; Start one like this makes a copy`;
  const head = `${s.key} steps, across ${s.copies} cop${s.copies === 1 ? 'y' : 'ies'} of this plan: finished runs in the last ${STEP_DAYS} days, cycle time in days at 50% and 85%`;
  const lines = s.rows.map((r) => `  ${r.key} ${r.title}: ${r.runs} run${r.runs === 1 ? '' : 's'}${r.cycle ? `, 50% ${r.cycle.p50}, 85% ${r.cycle.p85}` : ''}`);
  return [head, ...lines, ...(s.hidden ? [`  ${s.hidden} more you may not see`] : []), `A part of a copy forecasts from its step's runs once ${STEP_MIN} finished (vantage_read <key>#forecast).`].join('\n');
}
