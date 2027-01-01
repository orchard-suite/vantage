/**
 * A frame shaped by a panel's view (VAN-5072): the rows a table shows, the
 * series a chart draws, or the one number a stat or a gauge shows. A chart
 * takes its x stops from one column, its numbers from the y columns, and
 * its series from the split column's values, or from each y; values that
 * share an x stop and a series add up by the view's total. A frame whose
 * cells are trends draws each row as a series along time. Pure.
 */
import { compact, isChartKind, type ChartData, type ChartSeries } from '@vantage/render/chart';
import { RANGE_MS, type Range } from '../../dashboards/range.ts';
import { cellText, isTrend, lightColumn, lightOf, moneyOf, numberOf, numberText, type Bound, type Frame, type FrameColumn, type PanelData, type PanelStat } from './frame.ts';
import { type PanelView } from './spec.ts';
import { ysOf, type Total } from './names.ts';
import { metersOf, shareOf } from './meters.ts';
import { chosenOnly, labelMeans, painted, renamedMeans } from './meanings.ts';
import { deltaText, targetLine, toldOf, toneOf, tonesOf, without, type Told } from './tells.ts';
import { badRequest } from '../../http.ts';

/** The most series a chart draws; the rest add up as Other. */
export const MOST_SERIES = 8;
/** How many x stops a chart of names keeps by default, largest first: slices of a pie, bars, and the rest. */
const KEEP: Readonly<Record<string, number>> = { pie: 8, donut: 8, hbars: 12 };
const KEEP_ANY = 40;
const TABLE_ROWS = 25;
const ISO = /^\d{4}-\d{2}-\d{2}/;
/** What a stat's total says under its number. */
const TOTAL_CAPTION: Readonly<Record<Total, string>> = { sum: 'in all', avg: 'on average', min: 'at the lowest', max: 'at the highest', count: 'counted', last: 'newest' };

export interface ShapeOptions {
  readonly range: Range;
  /** The reader's zone, for the labels of times. */
  readonly zone: string;
  readonly now: number;
}

const numeric = (c: FrameColumn | undefined): boolean => c?.kind === 'number' || c?.kind === 'integer' || c?.kind === 'currency' || c?.money !== undefined;
const index = (f: Frame, id: string | undefined): number => (id === undefined ? -1 : f.columns.findIndex((c) => c.id === id || c.title === id));

/** Values added up as a total asks. */
function add(values: readonly number[], total: Total): number | null {
  if (!values.length) return total === 'count' ? 0 : null;
  if (total === 'count') return values.length;
  if (total === 'avg') return values.reduce((a, b) => a + b, 0) / values.length;
  if (total === 'min') return Math.min(...values);
  if (total === 'max') return Math.max(...values);
  if (total === 'last') return values[values.length - 1]!;
  return values.reduce((a, b) => a + b, 0);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MIDNIGHT = /^\d{4}-\d{2}-\d{2}(T00:00(:00(\.0+)?)?(Z|\+00:00))?$/;

/** A time as a chart's label: the hour across a day or two, else the day; a stop that is a day (`2026-03-01`) is that day wherever the reader is. */
function timeLabel(iso: string, span: number, zone: string): string {
  const day = DAY.test(iso);
  const d = new Date(day ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  if (day) return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return span <= 2 * 86_400_000 ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: zone }) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: zone });
}

/** Whether a range is short enough that its chart stops at each hour; a longer one stops at each day. */
const byHour = (range: Range): boolean => RANGE_MS[range] <= 2 * 86_400_000;

/** A time's day stop: a time at midnight UTC is a date with no time, and keeps its own day; any other time is its day where the reader is. */
function dayStopper(zone: string): (iso: string) => string {
  const dayOf = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return (iso) => (MIDNIGHT.test(iso) ? iso.slice(0, 10) : dayOf.format(new Date(iso)));
}

/**
 * A trend point's day stop. A point dated as a day (`2026-03-01`) is that
 * day's own value. A point at an instant is one Orrery's history drew: it
 * dates each at the end of the span it holds the value for (its `trendOf`),
 * so one at midnight UTC is the UTC day that just ended, and the newest,
 * dated at the end of today, is today.
 */
function spanStopper(zone: string): (iso: string) => string {
  const day = dayStopper(zone);
  return (iso) => {
    if (DAY.test(iso)) return iso;
    const ended = new Date(Date.parse(iso) - 1).toISOString();
    return MIDNIGHT.test(iso) ? ended.slice(0, 10) : day(ended);
  };
}

/** Every stop of the range, oldest first, so a chart along time spans the whole range it says it shows: each hour of a short range, else each day where the reader is. */
function rangeStops(o: ShapeOptions): string[] {
  const from = o.now - RANGE_MS[o.range];
  if (byHour(o.range)) {
    const out: string[] = [];
    for (let t = Math.floor(from / 3_600_000) * 3_600_000; t <= o.now; t += 3_600_000) out.push(`${new Date(t).toISOString().slice(0, 13)}:00:00Z`);
    return out;
  }
  const day = dayStopper(o.zone);
  const out = new Set<string>();
  // Half a day at a time, so a day a clock change makes short is never stepped over.
  for (let t = from; t <= o.now; t += 43_200_000) out.add(day(new Date(t).toISOString()));
  out.add(day(new Date(o.now).toISOString()));
  return [...out];
}

/** Each row a series along time, from its trend cells (`at`), cut to the range. A long range draws each point on the day it holds the value for, and every day of the range, empty where the trend holds none. */
function trendChart(f: Frame, at: number, o: ShapeOptions, v: PanelView): ChartData {
  const unit = v.unit;
  const from = o.now - RANGE_MS[o.range];
  const hourly = byHour(o.range);
  const day = spanStopper(o.zone);
  const byTime = new Map<string, Map<number, number>>();
  const name = index(f, 'title');
  f.rows.slice(0, MOST_SERIES).forEach((r, k) => {
    const t = r.values[at];
    if (!isTrend(t)) return;
    for (const p of [...t.points].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
      if (new Date(p.at).getTime() < from) continue;
      const stop = hourly ? p.at : day(p.at);
      (byTime.get(stop) ?? byTime.set(stop, new Map()).get(stop)!).set(k, p.value);
    }
  });
  const times = [...new Set([...(hourly ? [] : rangeStops(o)), ...byTime.keys()])].sort();
  const span = times.length ? new Date(times[times.length - 1]!).getTime() - new Date(times[0]!).getTime() : 0;
  const unitOf = f.rows.map((r) => r.values[at]).find(isTrend)?.unit;
  return {
    labels: times.map((t) => timeLabel(t, hourly ? span : Math.max(span, 3 * 86_400_000), o.zone)),
    series: chosenOnly(f.rows.slice(0, MOST_SERIES).map((r, k) => ({ name: cellText(r.values[name >= 0 ? name : 0]) || r.key, values: times.map((t) => byTime.get(t)?.get(k) ?? null) })), v),
    ...((unit ?? unitOf) !== undefined ? { unit: (unit ?? unitOf)! } : {}),
  };
}

/** A chart from rows: x stops from one column, a series for each split value or each y. */
/** Whether column `xi` holds a time in every row, so the range cuts the rows along it. */
const alongTime = (f: Frame, xi: number): boolean => xi >= 0 && f.rows.length > 0 && f.rows.every((r) => typeof r.values[xi] === 'string' && ISO.test(String(r.values[xi])));

/** The line an answer draws over time, where one of its columns is dated: its numbers held to a budget, else its first numbers. */
export function overTime(f: Frame): PanelView | undefined {
  const xi = f.columns.findIndex((_, i) => alongTime(f, i));
  if (xi < 0) return undefined;
  const numbers = f.columns.filter((c, i) => i !== xi && numeric(c));
  const held = numbers.filter((c) => c.budget?.max !== undefined);
  const ys = (held.length ? held : numbers).slice(0, 4).map((c) => c.id);
  return ys.length ? { show: 'line', x: f.columns[xi]!.id, y: ys.length === 1 ? ys[0]! : ys } : undefined;
}

function rowsChart(f: Frame, v: PanelView, o: ShapeOptions, told: Told): { readonly chart: ChartData; readonly along: boolean } {
  const ti = told.target ?? -1;
  const ys = ysOf(v).map((y) => index(f, y)).filter((i) => i >= 0 && i !== ti);
  const firstNumber = f.columns.findIndex((c, i) => numeric(c) && i !== ti);
  const yIdx = ys.length ? ys : firstNumber >= 0 ? [firstNumber] : [];
  const total: Total = v.total ?? (yIdx.length ? 'sum' : 'count');
  const xi = v.x !== undefined ? index(f, v.x) : Math.max(0, f.columns.findIndex((c, i) => !numeric(c) && !yIdx.includes(i) && i !== ti));
  const si = index(f, v.split);
  const timeX = alongTime(f, xi);
  // Along time, only the rows inside the range draw.
  const rows = timeX ? inRange(f.rows, xi, o) : f.rows;
  // Times across a day or two stop at each hour, and longer ones at each day.
  // A short range stops at each hour, and a longer one at each day.
  const hourly = timeX && byHour(o.range);
  const day = dayStopper(o.zone);
  const stopOf = (iso: string): string => (hourly ? `${new Date(iso).toISOString().slice(0, 13)}:00:00Z` : day(iso));
  const bucket = new Map<string, Map<string, number[]>>();
  // Each y's budget at each stop, where Orrery holds it to one and nothing splits it: the bound read as the number is.
  const held = si < 0 ? yIdx.flatMap((i) => (f.columns[i]?.budget?.max !== undefined ? [{ name: f.columns[i]!.title, bound: f.columns[i]!.budget!.max! }] : [])) : [];
  const bounds = new Map<string, Map<string, number[]>>();
  const boundAt = (b: Bound, r: Frame['rows'][number]): number | null => (typeof b === 'number' ? b : numberOf(r.values[index(f, b.column)]));
  const seriesTotal = new Map<string, number>();
  // The target each stop's rows name, drawn as the most of them.
  const targets = new Map<string, number[]>();
  for (const r of rows) {
    const x = timeX ? stopOf(String(r.values[xi])) : cellText(r.values[xi], f.columns[xi]?.money) || 'None';
    const lanes = si >= 0 ? [[cellText(r.values[si]) || 'None', yIdx[0]] as const] : yIdx.length ? yIdx.map((i) => [f.columns[i]!.title, i] as const) : [[f.columns[xi]?.title ?? 'Rows', -1] as const];
    for (const [name, yi] of lanes) {
      const n = yi === undefined || yi < 0 ? 1 : numberOf(r.values[yi]);
      if (n === null) continue;
      const at = bucket.get(x) ?? bucket.set(x, new Map()).get(x)!;
      (at.get(name) ?? at.set(name, []).get(name)!).push(n);
      seriesTotal.set(name, (seriesTotal.get(name) ?? 0) + n);
    }
    const t = ti >= 0 ? numberOf(r.values[ti]) : null;
    if (t !== null) (targets.get(x) ?? targets.set(x, []).get(x)!).push(t);
    for (const h of held) {
      const b = boundAt(h.bound, r);
      if (b === null) continue;
      const at = bounds.get(x) ?? bounds.set(x, new Map()).get(x)!;
      (at.get(h.name) ?? at.set(h.name, []).get(h.name)!).push(b);
    }
  }
  // A source that names its series draws every one, in its order and colors.
  const own = si >= 0 ? f.series : undefined;
  const names = own ? own.map((x) => x.name) : [...seriesTotal.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
  const kept = names.slice(0, names.length > MOST_SERIES ? MOST_SERIES - 1 : MOST_SERIES);
  const other = names.length > kept.length;
  const sumAt = (x: string): number => [...(bucket.get(x)?.values() ?? [])].flat().reduce((a, b) => a + b, 0);
  // A source that orders its stops itself draws every one, in its order, those with nothing at zero.
  const ordered = !timeX && f.order !== undefined;
  // Along time, every stop of the range draws, so the chart spans the range it says it shows: a count where no row fell is zero, and any other total is empty there.
  let stops = ordered ? [...f.order!] : timeX ? [...new Set([...rangeStops(o), ...bucket.keys()])] : [...bucket.keys()];
  if (timeX) stops.sort();
  else if (!ordered) stops.sort((a, b) => sumAt(b) - sumAt(a));
  const keep = v.rows ?? (ordered ? stops.length : (KEEP[v.show] ?? KEEP_ANY));
  const round = v.show === 'pie' || v.show === 'donut';
  const rest = !timeX && stops.length > keep ? stops.slice(keep - (round ? 1 : 0)) : [];
  if (rest.length) stops = stops.slice(0, keep - (round ? 1 : 0));
  const valueAt = (x: string | readonly string[], name: string | readonly string[]): number | null => {
    const xsAt = typeof x === 'string' ? [x] : x;
    const ns = typeof name === 'string' ? [name] : name;
    const n = add(xsAt.flatMap((xx) => ns.flatMap((nn) => bucket.get(xx)?.get(nn) ?? [])), total);
    return n === null && ordered ? 0 : n;
  };
  // A bound the same for every row is that one amount; one each row holds adds up as its number does.
  const limits: ChartSeries[] = [
    ...held.map((h) => ({ name: held.length > 1 ? `${h.name} budget` : 'Budget', values: stops.map((x) => (typeof h.bound === 'number' ? h.bound : add(bounds.get(x)?.get(h.name) ?? [], total))) })),
    ...(ti >= 0 ? [targetLine(f.columns[ti]!.title, stops, targets)] : []),
  ];
  const series: ChartSeries[] = painted([...kept.map((n, k) => ({ name: n, ...(own?.[k]!.hatch ? { hatch: true } : {}), values: stops.map((x) => valueAt(x, n)) })), ...(other ? [{ name: 'Other', values: stops.map((x) => valueAt(x, names.slice(kept.length))) }] : [])], v, f.columns[si], own);
  if (round && rest.length) {
    series.forEach((s, k) => ((s.values as (number | null)[]).push(valueAt(rest, k < kept.length ? kept[k]! : names.slice(kept.length)))));
    stops.push('Other');
  }
  const span = timeX && stops.length ? new Date(stops[stops.length - 1]!).getTime() - new Date(stops[0]!).getTime() : 0;
  const labels = timeX ? stops.map((s) => timeLabel(s, hourly ? span : Math.max(span, 3 * 86_400_000), o.zone)) : stops;
  const means = timeX || (!round && series.length !== 1) ? undefined : labelMeans(labels, v, f.columns[xi], round, !round && series[0]?.paint !== undefined);
  // Money reads in whole units with its symbol before it, as the stat beside it does.
  const money = total === 'count' ? undefined : f.columns[yIdx[0] ?? -1]?.money;
  if (money) {
    const { scale, symbol } = moneyOf(money);
    const scaled = (s: ChartSeries): ChartSeries => ({ ...s, values: s.values.map((n) => (n === null ? null : n / scale)) });
    return { chart: { labels, ...(means ? { means } : {}), series: series.map(scaled), ...(limits.length ? { limits: limits.map(scaled) } : {}), prefix: symbol, ...(money.whole ? { exact: true } : {}), ...(f.totals ? { totals: true } : {}), ...(f.said ? { tips: stops.map((x) => f.said![x] ?? x) } : {}), ...(v.unit ? { unit: v.unit } : {}) }, along: timeX };
  }
  return { chart: { labels, ...(means ? { means } : {}), series, ...(limits.length ? { limits } : {}), ...(v.unit ? { unit: v.unit } : {}) }, along: timeX };
}

/** The rows whose time, in column `xi`, falls inside the range. */
const inRange = (rows: Frame['rows'], xi: number, o: ShapeOptions): Frame['rows'] => {
  const from = o.now - RANGE_MS[o.range];
  return rows.filter((r) => new Date(String(r.values[xi])).getTime() >= from);
};

/** One number: the first row's y, or the rows' y added up as the view's total, with the light Orrery gives beside it and a trend's shape. */
function statOf(f: Frame, v: PanelView, o: ShapeOptions, skip: ReadonlySet<number>): PanelStat {
  const yi = ysOf(v).length ? index(f, ysOf(v)[0]) : f.columns.findIndex((c, i) => (numeric(c) || c.kind === 'trend') && !skip.has(i));
  const col = f.columns[yi];
  const first = f.rows[0];
  const cell = first?.values[yi];
  // Its own light, where Orrery judges this number against a budget; Vantage keeps no threshold of its own.
  const li = col ? lightColumn(f, col.id) : -1;
  const light = li >= 0 && !v.total ? lightOf(first?.values[li]) : undefined;
  const unit = v.unit ?? '';
  if (isTrend(cell)) {
    const from = o.now - RANGE_MS[o.range];
    const pts = cell.points.filter((p) => new Date(p.at).getTime() >= from);
    const last = pts[pts.length - 1]?.value ?? null;
    return { value: last, text: last === null ? 'None' : `${numberText(last, col?.money)}${unit || cell.unit || ''}`, spark: pts.map((p) => p.value), ...(light ? { light } : {}), ...(col ? { caption: col.title } : {}), ...(v.max ? { max: v.max } : {}) };
  }
  // A stat that names a date column as x adds up only the rows inside the range.
  const xi = v.x !== undefined ? index(f, v.x) : -1;
  const rows = alongTime(f, xi) ? inRange(f.rows, xi, o) : f.rows;
  const values = rows.map((r) => numberOf(r.values[yi])).filter((n): n is number => n !== null);
  const value = v.total ? add(v.total === 'count' ? rows.map(() => 1) : values, v.total) : yi < 0 ? (xi >= 0 ? rows.length : f.kept) : (values[0] ?? null);
  const text = value === null ? 'None' : col?.money ? numberText(value, col.money) : `${compact(value)}${unit}`;
  // A count reads by what it counts when the view names `rows`, as every other column reads by its name.
  const caption = col?.quiet && !v.total ? '' : !col || v.total === 'count' ? (v.names?.['rows'] ?? `${rows.length === 1 ? 'row' : 'rows'}`) : v.total ? `${col.title} ${TOTAL_CAPTION[v.total]}` : col.title;
  return { value, text, caption, ...(light ? { light } : {}), ...(v.max ? { max: v.max } : {}) };
}

/** How many numbers a headline shows. */
const HEADLINE_MOST = 4;

/** The first row's numbers, each large with its own light (VAN-5064 point 2): the columns the view names, else every number. */
function headlineOf(f: Frame, v: PanelView, skip: ReadonlySet<number>): PanelStat[] {
  const first = f.rows[0];
  if (!first) return [];
  const named = ysOf(v).map((y) => index(f, y)).filter((i) => i >= 0);
  const picked = named.length ? named : f.columns.flatMap((c, i) => (numeric(c) && !skip.has(i) ? [i] : []));
  return picked.slice(0, HEADLINE_MOST).map((i) => {
    const c = f.columns[i]!;
    const n = numberOf(first.values[i]);
    const li = lightColumn(f, c.id);
    const light = li >= 0 ? lightOf(first.values[li]) : undefined;
    const text = n === null ? 'None' : c.money ? numberText(n, c.money, true) : `${compact(n)}${v.unit ?? ''}`;
    return { value: n, text, caption: c.title, ...(light ? { light } : {}) };
  });
}

/** What the page draws for a frame, by the panel's view. */
/** How many rows a view shows of all its source keeps: a table, a list, or the grid shows its rows and needs no more; a number or a chart reads them all. */
export const shownRows = (v: PanelView): number | undefined => (v.show === 'headline' ? 1 : v.show === 'table' || v.show === 'list' || v.show === 'grid' ? (v.rows ?? TABLE_ROWS) : undefined);

/** A value the view gives words reads by them wherever it shows, a slice, a series, or a cell; it is found as it would read (`Yes`, `None`). Numbers keep their own. */
function withWords(f: Frame, words: Readonly<Record<string, string>>): Frame {
  const word = (x: unknown, c: FrameColumn | undefined): unknown => (numeric(c) ? x : (words[cellText(x, c?.money) || 'None'] ?? x));
  return { ...f, columns: f.columns.map((c) => (numeric(c) ? c : renamedMeans(c, words))), rows: f.rows.map((r) => ({ ...r, values: r.values.map((x, i) => word(x, f.columns[i])) })), ...(f.order ? { order: f.order.map((x) => words[x] ?? x) } : {}) };
}

/** What a frame shows by the panel's view, and whether the range cut it: a chart or a number along time, or a trend. */
export function shapeFrame(given: Frame, v: PanelView, o: ShapeOptions): Pick<PanelData, 'frame' | 'chart' | 'stat' | 'headline' | 'meters' | 'share' | 'ranged' | 'caption'> {
  // A column the view names reads by that name: its header, its series, and its stat's caption.
  const named = v.names ? { ...given, columns: given.columns.map((c) => (v.names?.[c.id] ? { ...c, title: v.names[c.id]! } : c)) } : given;
  const f = v.values ? withWords(named, v.values) : named;
  // A frame with no columns answered nothing, so it holds no column to refuse.
  const told = f.columns.length ? toldOf(f, v) : {};
  const skip = new Set(Object.values(told));
  if (v.show === 'headline') {
    const [lead, ...rest] = headlineOf(f, v, skip);
    return { headline: lead ? [toldStat(f, v, told, lead), ...rest] : [] };
  }
  if (v.show === 'stat' || v.show === 'gauge') {
    const stat = toldStat(f, v, told, statOf(f, v, o, skip));
    return { stat, ...(stat.spark !== undefined || (v.x !== undefined && alongTime(f, index(f, v.x))) ? { ranged: true } : {}) };
  }
  if (v.show === 'meters') return { meters: metersOf(f, v, told.target) };
  if (v.show === 'share') return { share: shareOf(f, v) };
  if (isChartKind(v.show)) {
    const ti = ysOf(v).length ? index(f, ysOf(v)[0]) : f.columns.findIndex((c) => c.kind === 'trend');
    const trends = ti >= 0 && f.rows.some((r) => isTrend(r.values[ti]));
    if (trends && told.target !== undefined) throw badRequest(`target: ${v.target} draws along rows, and this panel draws each row's trend: read rows with a column along x`);
    if (trends) return { chart: trendChart(f, ti, o, v), ranged: true };
    const { chart, along } = rowsChart(f, v, o, told);
    return { chart, ...(along ? { ranged: true } : {}) };
  }
  // Rows: the caption is a line under them, never a column, and the light column's cells wear their tones.
  const caption = told.caption !== undefined ? cellText(f.rows[0]?.values[told.caption], f.columns[told.caption]?.money) : '';
  const lit = told.light !== undefined ? { ...f, columns: f.columns.map((c, i) => (i === told.light ? { ...c, tones: tonesOf(v) } : c)) } : f;
  const shown = told.caption !== undefined ? without(lit, told.caption) : lit;
  return { frame: { ...shown, rows: shown.rows.slice(0, shownRows(v) ?? TABLE_ROWS) }, ...(caption ? { caption } : {}) };
}

/** A number with what the panel's own first row says of it: a line under it, its change, and the light its tones pick where no budget gives one. */
function toldStat(f: Frame, v: PanelView, told: Told, stat: PanelStat): PanelStat {
  const first = f.rows[0];
  if (!first) return stat;
  const line = told.caption !== undefined ? cellText(first.values[told.caption], f.columns[told.caption]?.money) : '';
  const delta = told.delta !== undefined ? deltaText(first.values[told.delta], f.columns[told.delta]) : undefined;
  const at = told.light;
  // A budget Orrery judges the number by wins over the panel's own light.
  const light = at !== undefined && !stat.light ? toneOf(v, first.values[at], f.columns[at]) : undefined;
  return { ...stat, ...(line ? { line } : {}), ...(delta ? { delta } : {}), ...(light ? { light, lightWord: cellText(first.values[at!], f.columns[at!]?.money) } : {}) };
}
