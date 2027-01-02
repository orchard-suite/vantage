/**
 * Sizes against runs (VAN-0007). A size promises that an item fits one
 * sitting, and the runs that worked it say whether it did. They also say
 * how long the size takes, two ways. Its agent time is the minutes agents
 * worked on it, which the hub works out from the estate's meter once the
 * item is done, however it closed (work-time.ts), else the seconds its run
 * records gave: a test suite or a person awaited is not counted. Its clock
 * time, read for a run record that gives no seconds, runs from the item's
 * first claim after its last run to this record, waits and all. Agent
 * time is the estimate an agent quotes, and the one a plan of several
 * items may add up (VAN-3124); clock time only bounds it. An estimate an
 * agent sent with its claim is scored against the run's time: estimate
 * over real time, per item. Read per kind and size from the items, never
 * stored and never judged by a model.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { once } from '../load/loader.ts';
import { reachOf, visibleWhere } from './access.ts';
import type { KindDef } from './kinds.ts';
import { tookText } from './runs-text.ts';
import { CLAIM_BEGAN, RUN_ENDED } from './began.ts';
import { onScale } from './kinds.ts';
import { bandText, estimatesHigh, overruns, SIZE_BANDS, SIZE_DAYS, SIZE_SAMPLE, SIZES, timesText, type Size } from './size-scale.ts';

/** The most open items over one run a read names. */
const OPEN_ROWS = 20;

/** How many items a time was read from, and its median and 85th percentile, in seconds. */
export interface Spread {
  readonly timed: number;
  readonly median: number;
  readonly p85: number;
}

/** One size of one kind: its finished items that runs worked, how many took more than one, and its open items already past one. */
export interface SizeRow {
  readonly size: string;
  readonly finished: number;
  readonly over: number;
  readonly median: number;
  /** Agent time per finished item, its runs' seconds summed, over the items whose every record gave seconds (VAN-3124). */
  readonly time: Spread | null;
  /** Clock time per finished item, over the items timed from a claim for some run: waits included, so it only bounds the agent time. */
  readonly clock: Spread | null;
  /** The finished items whose claims carried an estimate, and the median of estimate over real time (VAN-3124). */
  readonly estimates: { readonly scored: number; readonly ratio: number } | null;
  /** On the scale of agent time (VAN-3174), how many measured items took less than their band, within it, and more. */
  readonly band: { readonly below: number; readonly within: number; readonly above: number } | null;
  readonly open: readonly { readonly key: string; readonly title: string; readonly state: string; readonly runs: number }[];
}

/**
 * A select of one run record `e`'s sitting: its time, as `seconds`, what
 * the record gives, else the time from the item's first claim since its
 * run before this one to when the record says its work ended, null when the run took no claim;
 * `given`, whether the record gave it; and its `estimate`, in seconds, the
 * first a claim in the sitting carried.
 */
const RUN_SQL = (e: string): string =>
  `select coalesce((${e}.data -> 'run' ->> 'seconds')::float8, extract(epoch from coalesce(${RUN_ENDED(e)}, ${e}.at) - s.start)::float8) as seconds, ${e}.data -> 'run' ? 'seconds' as given, s.estimate
     from (select min(${CLAIM_BEGAN('c')}) as start, (array_agg((c.data ->> 'estimate')::float8 order by c.position) filter (where c.data ? 'estimate'))[1] as estimate
             from item_events c where c.item_id = ${e}.item_id and c.type = 'claimed' and c.position < ${e}.position
              and c.position > coalesce((select max(q.position) from item_events q where q.item_id = ${e}.item_id and q.type = 'ran' and q.position < ${e}.position), 0)) s`;

/**
 * A lateral select of item `i`'s time: `seconds`, the time worked out for
 * it once it was done (work-time.ts), else the sum over its run records
 * when every run has one; `measured`, whether that is agent time and not
 * clock time; `ratio`, its estimates over the time of the runs that carried
 * one, when any did; and `runs`, how many runs worked it.
 */
export const ITEM_TIME_SQL = (i: string): string =>
  `select coalesce(k.seconds::float8, r.seconds) as seconds, k.seconds is not null or coalesce(r.measured, false) as measured,
          case when k.seconds > 0 then coalesce(r.estimate, k.estimate) / k.seconds else r.ratio end as ratio, greatest(r.runs, k.runs, 0) as runs
     from (select case when count(*) = count(t.seconds) then sum(t.seconds) end as seconds, bool_and(t.given) as measured, sum(t.estimate) as estimate, count(*)::int as runs,
                  sum(t.estimate) filter (where t.seconds > 0) / nullif(sum(t.seconds) filter (where t.estimate is not null and t.seconds > 0), 0) as ratio
             from item_events e cross join lateral (${RUN_SQL('e')}) t where e.item_id = ${i}.id and e.type = 'ran') r
     left join (select m.seconds, m.runs, (select (c.data ->> 'estimate')::float8 from item_events c where c.item_id = m.item_id and c.type = 'claimed' and c.data ? 'estimate' order by c.position limit 1) as estimate
                  from item_times m where m.item_id = ${i}.id) k on true`;

/** A size's band edge in minutes, in SQL, for item `i`: `from` or `to`. */
const EDGE_SQL = (edge: 'from' | 'to'): string => `(case i.labels ->> 'size' ${SIZE_BANDS.map((b) => `when '${b.size}' then ${b[edge]}`).join(' ')} end)`;

type SizedKind = { readonly id: string; readonly definition: KindDef };

/** The sizes of one kind as the caller may see its items, in the order its size label lists them. */
export const sizesOf = async (ctx: AppContext, p: Principal, kind: SizedKind): Promise<SizeRow[]> => (await sizesIn(ctx, p, [kind])).get(kind.id)!;

/** The sizes of several kinds, by kind id, in one read for all of them. */
export async function sizesIn(ctx: AppContext, p: Principal, kinds: readonly SizedKind[]): Promise<Map<string, SizeRow[]>> {
  if (!kinds.length) return new Map();
  const [done, open] = await Promise.all([finishedIn(ctx, p, kinds), pastOneRun(ctx, p, kinds)]);
  return byKind(kinds, done, open);
}

/** As `sizesIn`, for a page that only draws how long a size takes: what its finished items took, and none of the open items past one run. */
export async function sizeTimesIn(ctx: AppContext, p: Principal, kinds: readonly SizedKind[]): Promise<Map<string, SizeRow[]>> {
  return kinds.length ? byKind(kinds, await finishedIn(ctx, p, kinds), []) : new Map();
}

interface Finished {
  readonly kind: string;
  readonly size: string;
  readonly finished: number;
  readonly over: number;
  readonly median: number;
  readonly timed: number;
  readonly t50: number | null;
  readonly t85: number | null;
  readonly clocked: number;
  readonly c50: number | null;
  readonly c85: number | null;
  readonly scored: number;
  readonly ratio: number | null;
  readonly below: number;
  readonly within: number;
  readonly above: number;
}

interface Past {
  readonly kind: string;
  readonly size: string;
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly runs: number;
}

/** The sized items of some kinds, as a condition on `i` and its two parameters. */
function sizedWhere(kinds: readonly SizedKind[]): { readonly sized: string; readonly of: readonly string[][] } {
  // A kind on the scale counts only items sized on it; an old word is read into the scale as the hub starts (VAN-3174).
  const sized = `i.kind_id = any($1::text[]) and i.labels ? 'size' and (i.kind_id <> all($2::text[]) or i.labels ->> 'size' in (${SIZES.map((x) => `'${x}'`).join(', ')}))`;
  return { sized, of: [kinds.map((k) => k.id), kinds.filter((k) => onScale(k.definition)).map((k) => k.id)] };
}

/** What the finished items of each size took. The path to an item and its run sheet ask the same of the same kinds, so it is read once a request. */
async function finishedIn(ctx: AppContext, p: Principal, kinds: readonly SizedKind[]): Promise<readonly Finished[]> {
  return once(`sizes finished\n${p.userId}\n${kinds.map((k) => k.id).sort().join(' ')}`, ['items', 'item_rows', 'item_events', 'item_times', 'item_kinds', 'grants'], async () => {
    const { sized, of } = sizedWhere(kinds);
    const minutes = 'r.seconds / 60.0';
    const vd = visibleWhere(await reachOf(ctx, p), 4);
    return ctx.dbRead.query<Finished>(
      `select i.kind_id as kind, i.labels ->> 'size' as size, count(*)::int as finished, count(*) filter (where r.runs > 1)::int as over, percentile_disc(0.5) within group (order by r.runs) as median,
              count(r.seconds) filter (where r.measured)::int as timed, percentile_cont(0.5) within group (order by r.seconds) filter (where r.measured) as t50, percentile_cont(0.85) within group (order by r.seconds) filter (where r.measured) as t85,
              count(r.seconds) filter (where not r.measured)::int as clocked, percentile_cont(0.5) within group (order by r.seconds) filter (where not r.measured) as c50, percentile_cont(0.85) within group (order by r.seconds) filter (where not r.measured) as c85,
              count(r.ratio)::int as scored, percentile_cont(0.5) within group (order by r.ratio) as ratio,
              count(*) filter (where r.measured and ${minutes} < ${EDGE_SQL('from')})::int as below, count(*) filter (where r.measured and ${minutes} >= ${EDGE_SQL('from')} and ${minutes} < ${EDGE_SQL('to')})::int as within, count(*) filter (where r.measured and ${minutes} >= ${EDGE_SQL('to')})::int as above
         from items i left join lateral (${ITEM_TIME_SQL('i')}) r on true
        where ${sized} and r.runs > 0 and i.class = 'done' and i.state_since > now() - make_interval(days => $3) and ${vd.sql} group by 1, 2`,
      [...of, SIZE_DAYS, ...vd.params],
    );
  });
}

/** What each size of the scale of agent time took across every kind on it: the usual time of a size its own kind has not measured yet. A size with too few measured items has none. */
async function usualTimes(ctx: AppContext, p: Principal): Promise<ReadonlyMap<string, Spread>> {
  return once(`sizes usual\n${p.userId}`, ['items', 'item_rows', 'item_events', 'item_times', 'item_kinds', 'grants'], async () => {
    const kinds = (await ctx.dbRead.query<SizedKind>('select id, definition from item_kinds where org_id = $1', [p.orgId])).filter((k) => onScale(k.definition));
    if (!kinds.length) return new Map();
    const { sized, of } = sizedWhere(kinds);
    const vis = visibleWhere(await reachOf(ctx, p), 5);
    const rows = await ctx.dbRead.query<{ size: string; timed: number; median: number; p85: number }>(
      `select i.labels ->> 'size' as size, count(*)::int as timed, percentile_cont(0.5) within group (order by r.seconds) as median, percentile_cont(0.85) within group (order by r.seconds) as p85
         from items i cross join lateral (${ITEM_TIME_SQL('i')}) r
        where ${sized} and i.class = 'done' and i.state_since > now() - make_interval(days => $3) and r.measured and r.seconds is not null and ${vis.sql}
        group by 1 having count(*) >= $4`,
      [...of, SIZE_DAYS, SIZE_SAMPLE, ...vis.params],
    );
    return new Map(rows.map((r) => [r.size, { timed: Number(r.timed), median: Number(r.median), p85: Number(r.p85) }]));
  });
}

/** `usualTimes`' medians, in minutes. */
export const usualMinutes = async (ctx: AppContext, p: Principal): Promise<ReadonlyMap<string, number>> => new Map([...(await usualTimes(ctx, p))].map(([size, t]) => [size, t.median / 60]));

/** What each size of a kind on the scale usually takes: what its own items took where enough are measured, else what every kind's did. Empty for a kind sized another way. */
export async function usualSizes(ctx: AppContext, p: Principal, kind: SizedKind): Promise<ReadonlyMap<Size, Spread>> {
  if (!onScale(kind.definition)) return new Map();
  const own = new Map(((await sizeTimesIn(ctx, p, [kind])).get(kind.id) ?? []).flatMap((r) => (r.time && r.time.timed >= SIZE_SAMPLE ? [[r.size, r.time] as const] : [])));
  const all = SIZES.every((x) => own.has(x)) ? new Map<string, Spread>() : await usualTimes(ctx, p);
  return new Map(SIZES.flatMap((x) => { const t = own.get(x) ?? all.get(x); return t ? [[x, t] as const] : []; }));
}

/** Each kind's open items already past one run, the most runs first. */
async function pastOneRun(ctx: AppContext, p: Principal, kinds: readonly SizedKind[]): Promise<readonly Past[]> {
  const { sized, of } = sizedWhere(kinds);
  const vo = visibleWhere(await reachOf(ctx, p), 3);
  return ctx.dbRead.query<Past>(
    `select kind, size, key, title, state, runs
       from (select i.kind_id as kind, i.labels ->> 'size' as size, i.key, i.title, i.state, i.runs, row_number() over (partition by i.kind_id order by i.runs desc, i.key) as nth
               from items i where ${sized} and i.runs > 1 and i.class in ('not-started', 'in-progress') and ${vo.sql}) o
      where nth <= ${OPEN_ROWS} order by runs desc, key`,
    [...of, ...vo.params],
  );
}

function byKind(kinds: readonly SizedKind[], done: readonly Finished[], open: readonly Past[]): Map<string, SizeRow[]> {
  return new Map(kinds.map((k) => [k.id, rowsOf(k.definition, done.filter((d) => d.kind === k.id), open.filter((o) => o.kind === k.id))]));

  function rowsOf(def: KindDef, ended: readonly Finished[], past: readonly Past[]): SizeRow[] {
    const choices = def.labels.find((l) => l.name === 'size')?.choices ?? [];
    const sizes = [...new Set([...ended.map((d) => d.size), ...past.map((o) => o.size)])].sort((a, b) => rank(choices, a) - rank(choices, b) || a.localeCompare(b));
    return sizes.map((size) => {
      const d = ended.find((x) => x.size === size);
      const time = d && Number(d.timed) ? { timed: Number(d.timed), median: Number(d.t50), p85: Number(d.t85) } : null;
      const clock = d && Number(d.clocked) ? { timed: Number(d.clocked), median: Number(d.c50), p85: Number(d.c85) } : null;
      const estimates = d && Number(d.scored) ? { scored: Number(d.scored), ratio: Number(d.ratio) } : null;
      const band = onScale(def) && d && Number(d.timed) ? { below: Number(d.below), within: Number(d.within), above: Number(d.above) } : null;
      return { size, finished: d?.finished ?? 0, over: d?.over ?? 0, median: Number(d?.median ?? 0), time, clock, estimates, band, open: past.filter((o) => o.size === size).map(({ key, title, state, runs }) => ({ key, title, state, runs: Number(runs) })) };
    });
  }
}

const scaledSize = (def: KindDef, size: string): boolean => onScale(def) && (SIZES as readonly string[]).includes(size);

const rank = (choices: readonly string[], size: string): number => (choices.includes(size) ? choices.indexOf(size) : choices.length);

/** `<KIND>#sizes`: per size, what its finished items took, and its open items already past one run. */
export function sizesText(prefix: string, def: KindDef, rows: readonly SizeRow[]): string {
  if (!def.labels.some((l) => l.name === 'size')) return `${prefix} has no size label, so nothing measures its sizes against runs`;
  const head = `${prefix} sizes against runs: finished in the last ${SIZE_DAYS} days by a run, the agent time they took (the minutes agents worked on each, however it closed), their clock time where only a run record says (claim to finish, waits included), how far estimates sent with a claim were off, and open items past one run. Quote a size's agent time as the estimate of one item; a plan of several adds up agent time, never clock time (VAN-3124)`;
  const scale = onScale(def) ? `\nSizes are bands of agent time (VAN-3174): ${SIZES.map((x) => bandText(x)).join('; ')}. Give an item its estimate in agent minutes as its size, or with its claim, and the hub sets the band; work over 6 hours is split into parts.` : '';
  if (!rows.length) return `${head}${scale}\nnone yet: no run finished a sized item`;
  return [
    head + scale,
    ...rows.flatMap((r) => [
      `${scaledSize(def, r.size) ? bandText(r.size as Size) : r.size}: ${r.finished} finished, ${r.over} took more than one run${r.finished ? `, median ${r.median}` : ''}${overruns(r.finished, r.over) ? '; most take more than one, so split items of this size or change what it means here' : ''}`,
      ...(r.time ? [`  agent time: median ${spreadText(r.time)} measured)`] : r.finished ? ['  agent time: not measured yet, no meter knows the runs that did it'] : []),
      ...(r.clock ? [`  clock time: median ${spreadText(r.clock)} timed from claim to finish, waits included${r.time ? '' : '; it only bounds the agent time, so never add it up for a plan'})`] : []),
      ...(r.band ? [`  against its band: ${r.band.within} within, ${r.band.below} took less, ${r.band.above} took more`] : []),
      ...(r.estimates ? [`  estimates: ${r.estimates.scored} scored, median ${timesText(r.estimates.ratio)} the real time${estimatesHigh(r.estimates.scored, r.estimates.ratio) ? '; they run high, so quote the agent time above' : ''}`] : []),
      ...r.open.map((o) => `  ${o.key}  ${o.state}  ${o.runs} runs  ${o.title}`),
    ]),
  ].join('\n');
}


/** A time's median and 85th percentile and its count, in words: "12 m, 85% within 30 m (7". */
const spreadText = (t: Spread): string => `${tookText(t.median * 1000)}, 85% within ${tookText(t.p85 * 1000)} (${t.timed}`;

/** The size whose band holds what a size usually took, when that is another one. */
function meantSize(size: Size, t: Spread): Size | undefined {
  const held = SIZE_BANDS.find((b) => t.median / 60 < b.to)?.size ?? 'XL';
  return held === size ? undefined : held;
}

/** What one size usually takes, for whoever just set it: "L here usually takes 30 m, 85% within 1 h 12 m (40 measured), which is M: size the next one like it M"; empty when nothing is measured. */
export function usualText(size: string, usual: ReadonlyMap<Size, Spread>): string {
  const t = usual.get(size as Size);
  if (!t) return '';
  const meant = meantSize(size as Size, t);
  return `${size} here usually takes ${spreadText(t)} measured)${meant ? `, which is ${meant}: if this is like those, size it ${meant}` : ''}`;
}

/** What every size usually takes, for whoever is about to pick one; empty when nothing is measured. */
export function usualLine(usual: ReadonlyMap<Size, Spread>): string {
  if (!usual.size) return '';
  const each = [...usual].map(([size, t]) => { const meant = meantSize(size, t); return `${size} took ${tookText(t.median * 1000)}${meant ? ` (that is ${meant})` : ''}`; });
  return `what each size took here at the median: ${each.join(', ')}. Estimate from these, never from a guess`;
}
