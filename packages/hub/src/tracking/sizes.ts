/**
 * Sizes against runs (VAN-0007). A size promises that an item fits one
 * sitting, and its run records say whether it did: each finished run
 * writes one, and the item counts them. Each run also says how long the
 * size takes: the seconds its record gives, or, when it gives none, the
 * time from the item's first claim after its last run to this record.
 * That time is the estimate an agent quotes (VAN-3124). Read per kind
 * and size from the items, never stored and never judged by a model.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from './access.ts';
import type { KindDef } from './kinds.ts';
import { tookText } from './runs-text.ts';

/** How far back finished work counts toward what a size means now. */
export const SIZE_DAYS = 90;
/** How many finished items of a size it takes before what they took says anything. */
export const SIZE_SAMPLE = 5;
/** The most open items over one run a read names. */
const OPEN_ROWS = 20;

/** One size of one kind: its finished items that runs worked, how many took more than one, and its open items already past one. */
export interface SizeRow {
  readonly size: string;
  readonly finished: number;
  readonly over: number;
  readonly median: number;
  /** Agent time per finished item, its runs' time summed, over the items whose every run is timed (VAN-3124). */
  readonly time: { readonly timed: number; readonly median: number; readonly p85: number } | null;
  readonly open: readonly { readonly key: string; readonly title: string; readonly state: string; readonly runs: number }[];
}

/** Whether most of a size's finished items took more than one run, on enough of them to say so. */
export const overruns = (finished: number, over: number): boolean => finished >= SIZE_SAMPLE && over * 2 > finished;

/**
 * A select of one run record `e`'s time, as `seconds`: what the record
 * gives, else the time from the item's first claim since its run before
 * this one to the record; null when the run took no claim.
 */
const RUN_SECONDS_SQL = (e: string): string =>
  `select coalesce((${e}.data -> 'run' ->> 'seconds')::float8, extract(epoch from ${e}.at - (
     select min(c.at) from item_events c where c.item_id = ${e}.item_id and c.type = 'claimed' and c.position < ${e}.position
        and c.position > coalesce((select max(q.position) from item_events q where q.item_id = ${e}.item_id and q.type = 'ran' and q.position < ${e}.position), 0)))::float8) as seconds`;

/** The sizes of one kind as the caller may see its items, in the order its size label lists them. */
export async function sizesOf(ctx: AppContext, p: Principal, kind: { readonly id: string; readonly definition: KindDef }): Promise<SizeRow[]> {
  const reach = await reachOf(ctx, p);
  const sized = "i.kind_id = $1 and i.labels ? 'size'";
  const [vd, vo] = [visibleWhere(reach, 3), visibleWhere(reach, 2)];
  const [done, open] = await Promise.all([
    ctx.dbRead.query<{ size: string; finished: number; over: number; median: number; timed: number; t50: number | null; t85: number | null }>(
      `select i.labels ->> 'size' as size, count(*)::int as finished, count(*) filter (where i.runs > 1)::int as over, percentile_disc(0.5) within group (order by i.runs) as median,
              count(r.seconds)::int as timed, percentile_cont(0.5) within group (order by r.seconds) as t50, percentile_cont(0.85) within group (order by r.seconds) as t85
         from items i left join lateral (select case when count(*) = count(t.seconds) then sum(t.seconds) end as seconds from item_events e cross join lateral (${RUN_SECONDS_SQL('e')}) t where e.item_id = i.id and e.type = 'ran') r on true
        where ${sized} and i.runs > 0 and i.class = 'done' and i.state_since > now() - make_interval(days => $2) and ${vd.sql} group by 1`,
      [kind.id, SIZE_DAYS, ...vd.params],
    ),
    ctx.dbRead.query<{ size: string; key: string; title: string; state: string; runs: number }>(
      `select i.labels ->> 'size' as size, i.key, i.title, i.state, i.runs from items i where ${sized} and i.runs > 1 and i.class in ('not-started', 'in-progress') and ${vo.sql} order by i.runs desc, i.key limit ${OPEN_ROWS}`,
      [kind.id, ...vo.params],
    ),
  ]);
  const choices = kind.definition.labels.find((l) => l.name === 'size')?.choices ?? [];
  const sizes = [...new Set([...done.map((d) => d.size), ...open.map((o) => o.size)])].sort((a, b) => rank(choices, a) - rank(choices, b) || a.localeCompare(b));
  return sizes.map((size) => {
    const d = done.find((x) => x.size === size);
    const time = d && Number(d.timed) ? { timed: Number(d.timed), median: Number(d.t50), p85: Number(d.t85) } : null;
    return { size, finished: d?.finished ?? 0, over: d?.over ?? 0, median: Number(d?.median ?? 0), time, open: open.filter((o) => o.size === size).map(({ size: _, ...o }) => ({ ...o, runs: Number(o.runs) })) };
  });
}

const rank = (choices: readonly string[], size: string): number => (choices.includes(size) ? choices.indexOf(size) : choices.length);

/** `<KIND>#sizes`: per size, what its finished items took, and its open items already past one run. */
export function sizesText(prefix: string, def: KindDef, rows: readonly SizeRow[]): string {
  if (!def.labels.some((l) => l.name === 'size')) return `${prefix} has no size label, so nothing measures its sizes against runs`;
  const head = `${prefix} sizes against runs: finished in the last ${SIZE_DAYS} days with a run record, the agent time they took (a run's seconds, else claim to finish), and open items past one run. Quote a size's agent time as its estimate (VAN-3124)`;
  if (!rows.length) return `${head}\nnone yet: no sized item has a run record`;
  return [
    head,
    ...rows.flatMap((r) => [
      `${r.size}: ${r.finished} finished, ${r.over} took more than one run${r.finished ? `, median ${r.median}` : ''}${overruns(r.finished, r.over) ? '; most take more than one, so split items of this size or change what it means here' : ''}`,
      ...(r.time ? [`  agent time: median ${tookText(r.time.median * 1000)}, 85% within ${tookText(r.time.p85 * 1000)} (${r.time.timed} timed)`] : r.finished ? ['  agent time: not measured yet, no run on it gave seconds or took a claim'] : []),
      ...r.open.map((o) => `  ${o.key}  ${o.state}  ${o.runs} runs  ${o.title}`),
    ]),
  ].join('\n');
}
