/**
 * Sizes against runs (VAN-0007). A size promises that an item fits one
 * sitting, and its run records say whether it did: each finished run
 * writes one, and the item counts them. Each run also says how long the
 * size takes: the seconds its record gives, or, when it gives none, the
 * time from the item's first claim after its last run to this record.
 * That time is the estimate an agent quotes (VAN-3124). An estimate an
 * agent sent with its claim is scored against that time: estimate over
 * real time, per item. A run that ships several items of a kind is a
 * sitting, and its time per item is what a plan of several items takes
 * each: items share a sitting's start and its waits, so adding up the
 * time per size overstates a plan. Read per kind and size from the
 * items, never stored and never judged by a model.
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
/** How many times its real time a kind's estimates may run, at the median, before an insight says they run high. */
export const ESTIMATE_HIGH = 2;
/** How many items of a kind a run must ship to count as a sitting of several. */
export const SITTING_ITEMS = 2;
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
  /** The finished items whose claims carried an estimate, and the median of estimate over real time (VAN-3124). */
  readonly estimates: { readonly scored: number; readonly ratio: number } | null;
  readonly open: readonly { readonly key: string; readonly title: string; readonly state: string; readonly runs: number }[];
}

/** The runs that shipped several items of a kind: their time per item, from the run's first claim to its last run record, and the run that shipped the most. */
export interface Sittings {
  readonly count: number;
  readonly median: number;
  readonly p85: number;
  readonly largest: { readonly items: number; readonly seconds: number };
}

/** Whether a kind's estimates run high: a median past ESTIMATE_HIGH, on enough items to say so. */
export const estimatesHigh = (scored: number, ratio: number): boolean => scored >= SIZE_SAMPLE && ratio > ESTIMATE_HIGH;

/** Whether most of a size's finished items took more than one run, on enough of them to say so. */
export const overruns = (finished: number, over: number): boolean => finished >= SIZE_SAMPLE && over * 2 > finished;

/**
 * A select of one run record `e`'s sitting: its time, as `seconds`, what
 * the record gives, else the time from the item's first claim since its
 * run before this one to the record, null when the run took no claim;
 * and its `estimate`, in seconds, the first a claim in the sitting carried.
 */
const RUN_SQL = (e: string): string =>
  `select coalesce((${e}.data -> 'run' ->> 'seconds')::float8, extract(epoch from ${e}.at - s.start)::float8) as seconds, s.estimate
     from (select min(c.at) as start, (array_agg((c.data ->> 'estimate')::float8 order by c.position) filter (where c.data ? 'estimate'))[1] as estimate
             from item_events c where c.item_id = ${e}.item_id and c.type = 'claimed' and c.position < ${e}.position
              and c.position > coalesce((select max(q.position) from item_events q where q.item_id = ${e}.item_id and q.type = 'ran' and q.position < ${e}.position), 0)) s`;

/**
 * A lateral select of item `i`'s time over its run records: `seconds`,
 * summed, when every run has a time; and `ratio`, its estimates over the
 * time of the runs that carried one, when any did.
 */
export const ITEM_TIME_SQL = (i: string): string =>
  `select case when count(*) = count(t.seconds) then sum(t.seconds) end as seconds,
          sum(t.estimate) filter (where t.seconds > 0) / nullif(sum(t.seconds) filter (where t.estimate is not null and t.seconds > 0), 0) as ratio
     from item_events e cross join lateral (${RUN_SQL('e')}) t where e.item_id = ${i}.id and e.type = 'ran'`;

/** The sizes of one kind as the caller may see its items, in the order its size label lists them. */
export async function sizesOf(ctx: AppContext, p: Principal, kind: { readonly id: string; readonly definition: KindDef }): Promise<SizeRow[]> {
  const reach = await reachOf(ctx, p);
  const sized = "i.kind_id = $1 and i.labels ? 'size'";
  const [vd, vo] = [visibleWhere(reach, 3), visibleWhere(reach, 2)];
  const [done, open] = await Promise.all([
    ctx.dbRead.query<{ size: string; finished: number; over: number; median: number; timed: number; t50: number | null; t85: number | null; scored: number; ratio: number | null }>(
      `select i.labels ->> 'size' as size, count(*)::int as finished, count(*) filter (where i.runs > 1)::int as over, percentile_disc(0.5) within group (order by i.runs) as median,
              count(r.seconds)::int as timed, percentile_cont(0.5) within group (order by r.seconds) as t50, percentile_cont(0.85) within group (order by r.seconds) as t85,
              count(r.ratio)::int as scored, percentile_cont(0.5) within group (order by r.ratio) as ratio
         from items i left join lateral (${ITEM_TIME_SQL('i')}) r on true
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
    const estimates = d && Number(d.scored) ? { scored: Number(d.scored), ratio: Number(d.ratio) } : null;
    return { size, finished: d?.finished ?? 0, over: d?.over ?? 0, median: Number(d?.median ?? 0), time, estimates, open: open.filter((o) => o.size === size).map(({ size: _, ...o }) => ({ ...o, runs: Number(o.runs) })) };
  });
}

/** The sittings of one kind's items the caller may see, over SIZE_DAYS; null when no run shipped SITTING_ITEMS of them. */
export async function sittingsOf(ctx: AppContext, p: Principal, kindId: string): Promise<Sittings | null> {
  const v = visibleWhere(await reachOf(ctx, p), 3);
  const [row] = await ctx.dbRead.query<{ count: number; median: number | null; p85: number | null; items: number | null; seconds: number | null }>(
    `with s as (
       select e.run, count(distinct e.item_id) filter (where e.type = 'ran')::int as shipped,
              extract(epoch from max(e.at) filter (where e.type = 'ran') - min(e.at) filter (where e.type = 'claimed'))::float8 as seconds
         from item_events e join items i on i.id = e.item_id
        where e.kind_id = $1 and e.run is not null and e.type in ('claimed', 'ran') and e.at > now() - make_interval(days => $2) and ${v.sql}
        group by e.run)
     select count(*)::int as count, percentile_cont(0.5) within group (order by seconds / shipped) as median, percentile_cont(0.85) within group (order by seconds / shipped) as p85,
            (array_agg(shipped order by shipped desc, seconds))[1] as items, (array_agg(seconds order by shipped desc, seconds))[1] as seconds
       from s where shipped >= ${SITTING_ITEMS} and seconds > 0`,
    [kindId, SIZE_DAYS, ...v.params],
  );
  if (!row || !Number(row.count)) return null;
  return { count: Number(row.count), median: Number(row.median), p85: Number(row.p85), largest: { items: Number(row.items), seconds: Number(row.seconds) } };
}

const rank = (choices: readonly string[], size: string): number => (choices.includes(size) ? choices.indexOf(size) : choices.length);

/** `<KIND>#sizes`: per size, what its finished items took, and its open items already past one run; then what a sitting of several items took per item. */
export function sizesText(prefix: string, def: KindDef, rows: readonly SizeRow[], sittings: Sittings | null): string {
  const sat = sittings ? [sittingsText(sittings)] : [];
  if (!def.labels.some((l) => l.name === 'size')) return [`${prefix} has no size label, so nothing measures its sizes against runs`, ...sat].join('\n');
  const head = `${prefix} sizes against runs: finished in the last ${SIZE_DAYS} days with a run record, the agent time they took (a run's seconds, else claim to finish), how far estimates sent with a claim were off, and open items past one run. Quote a size's agent time as the estimate of one item (VAN-3124)`;
  if (!rows.length) return [head, 'none yet: no sized item has a run record', ...sat].join('\n');
  return [
    head,
    ...rows.flatMap((r) => [
      `${r.size}: ${r.finished} finished, ${r.over} took more than one run${r.finished ? `, median ${r.median}` : ''}${overruns(r.finished, r.over) ? '; most take more than one, so split items of this size or change what it means here' : ''}`,
      ...(r.time ? [`  agent time: median ${tookText(r.time.median * 1000)}, 85% within ${tookText(r.time.p85 * 1000)} (${r.time.timed} timed)`] : r.finished ? ['  agent time: not measured yet, no run on it gave seconds or took a claim'] : []),
      ...(r.estimates ? [`  estimates: ${r.estimates.scored} scored, median ${timesText(r.estimates.ratio)} the real time${estimatesHigh(r.estimates.scored, r.estimates.ratio) ? '; they run high, so quote the agent time above' : ''}`] : []),
      ...r.open.map((o) => `  ${o.key}  ${o.state}  ${o.runs} runs  ${o.title}`),
    ]),
    ...sat,
  ].join('\n');
}

/** The sittings line: what a plan of several items quotes, per item, in place of the time per size added up. */
const sittingsText = (s: Sittings): string =>
  `sittings: ${s.count} ${s.count === 1 ? 'run' : 'runs'} shipped ${SITTING_ITEMS} or more items; per item, median ${tookText(s.median * 1000)}, 85% within ${tookText(s.p85 * 1000)}; the largest shipped ${s.largest.items} in ${tookText(s.largest.seconds * 1000)}. A plan of several items is its count times the median per item here, never the agent time per size added up`;

/** An estimate over its real time, in words: "2.1 times". */
export const timesText = (ratio: number): string => `${(Math.round(ratio * 10) / 10).toFixed(1)} times`;
