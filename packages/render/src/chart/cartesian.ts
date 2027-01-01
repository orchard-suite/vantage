/**
 * Charts along an x axis (VAN-5072): lines, areas, stacked areas, bars,
 * stacked bars, and bars laid sideways. Each series is a family's color;
 * each x stop is a hover column naming every series' value there.
 */
import type { ChartData, ChartKind, ChartSeries } from './data.ts';
import { niceTop, shownLabels, ticks, valueText } from './scales.ts';
import { RULES } from '@vantage/layout/style';
import type { Meaning } from './meaning.ts';
import { hatchPath, INK2, LIMIT, LINE, MUTED, seriesPaint, type Column, type Light, type Paint, type Scene, type Shape, type Tip } from './scene.ts';

const { font: FONT, leftMin: LEFT_MIN, pad: PAD, labelEach: LABEL_EACH, hatch: HATCH } = RULES.panelChart;

const num = (v: number | null | undefined): number => (v === null || v === undefined || !Number.isFinite(v) ? 0 : v);
/** A series' paint: its own, else the next in the chart's order; a limit's own, else the budget's. */
const paintOf = (s: ChartSeries, k: number): Paint => s.paint ?? seriesPaint(k);
/** What a legend or a tip says of a series beside its color: that it is striped, and what it means. */
const marked = (s: ChartSeries): { readonly hatch?: true; readonly light?: Light } => ({ ...(s.hatch ? { hatch: true } : {}), ...(s.light ? { light: s.light } : {}) });
/** A bar's meaning by its label, where the chart draws one series. */
const barMeans = (d: ChartData, i: number): Meaning | undefined => (d.series.length === 1 ? d.means?.[i] : undefined);
const limitPaint = (s: ChartSeries): Paint => s.paint ?? LIMIT;
const say = (d: ChartData, v: number | null | undefined): string => (v === null || v === undefined || !Number.isFinite(v) ? 'none' : d.exact ? (v > 0 && v < 1 ? `<${d.prefix ?? ''}1${d.unit ?? ''}` : `${d.prefix ?? ''}${Math.round(v).toLocaleString('en-US')}${d.unit ?? ''}`) : valueText(d, v));

/** The hover tip at x stop `i`: its label and every series' value there. */
function tipAt(d: ChartData, i: number): Tip {
  const bar = barMeans(d, i);
  return { title: d.tips?.[i] ?? d.labels[i] ?? '', rows: [...d.series.flatMap((s, k) => (d.exact && !num(s.values[i]) ? [] : [{ name: s.name, paint: paintOf(s, k), ...marked(s), ...bar, value: say(d, s.values[i]) }])), ...(d.limits ?? []).map((s) => ({ name: s.name, paint: limitPaint(s), value: say(d, s.values[i]) }))] };
}

/** The highest a limit reaches at stop `i`, so the axis holds it. */
const limitAt = (d: ChartData, i: number): number => Math.max(0, ...(d.limits ?? []).map((s) => num(s.values[i])));

/** Each limit as a dashed line through its stops (`x`), a step where it changes. */
function limitShapes(d: ChartData, x: (i: number) => number, y: (v: number) => number, half = 0): Shape[] {
  return (d.limits ?? []).flatMap((s): Shape[] => {
    const pts = s.values.flatMap((v, i) => (v === null || !Number.isFinite(v) ? [] : [[x(i) - half, y(v)] as const, [x(i) + half, y(v)] as const]));
    if (!pts.length) return [];
    return [{ kind: 'path', d: pts.map(([px, py], j) => `${j ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join(''), stroke: limitPaint(s), width: 1.4, dash: true }];
  });
}

/** Each mark as a dashed line down the plot at its stop, with its name at the top. */
function markShapes(d: ChartData, x: (i: number) => number, plotTop: number, plotBottom: number): Shape[] {
  // A name is drawn only where it clears the one before it; every mark keeps its line.
  let named = Number.NEGATIVE_INFINITY;
  return [...(d.marks ?? [])]
    .sort((a, b) => a.at - b.at)
    .flatMap((m): Shape[] => {
      if (m.at < 0 || m.at >= d.labels.length) return [];
      const at = x(m.at);
      const last = m.at > d.labels.length * 0.8;
      const line: Shape = { kind: 'line', x1: at, x2: at, y1: plotTop, y2: plotBottom, stroke: INK2, width: 1, dash: true };
      if (at - named < FONT * 6) return [line];
      named = at;
      return [line, { kind: 'text', x: at + (last ? -3 : 3), y: plotTop + FONT - 2, text: m.name, size: FONT, fill: MUTED, anchor: last ? 'end' : 'start' }];
    });
}

/** The y axis: its gridlines and numbers, and how wide its numbers are. */
function yAxis(d: ChartData, top: number, w: number, plotTop: number, plotBottom: number): { readonly shapes: Shape[]; readonly left: number } {
  const marks = ticks(top);
  const words = marks.map((t) => valueText(d, t, undefined));
  const left = Math.max(LEFT_MIN, Math.max(...words.map((s) => s.length)) * FONT * 0.6 + 8);
  const shapes: Shape[] = [];
  marks.forEach((t, i) => {
    const y = plotBottom - ((plotBottom - plotTop) * t) / top;
    shapes.push({ kind: 'line', x1: left, x2: w - PAD.right, y1: y, y2: y, stroke: LINE, width: 1 });
    shapes.push({ kind: 'text', x: left - 6, y: y + 3.5, text: words[i]!, size: FONT, fill: MUTED, anchor: 'end' });
  });
  return { shapes, left };
}

/** Lines, areas, and stacked areas: a point per x stop, joined. */
function along(kind: ChartKind, d: ChartData, w: number, h: number): Scene {
  const n = d.labels.length;
  const stacked = kind === 'stacked-area';
  const tops = d.labels.map((_, i) => Math.max(limitAt(d, i), stacked ? d.series.reduce((a, s) => a + Math.max(0, num(s.values[i])), 0) : Math.max(0, ...d.series.map((s) => num(s.values[i])))));
  const top = niceTop(Math.max(...tops, 0) * 1.05);
  const plotTop = PAD.top;
  const plotBottom = h - PAD.bottom;
  const axis = yAxis(d, top, w, plotTop, plotBottom);
  const x = (i: number): number => axis.left + (n > 1 ? ((w - PAD.right - axis.left) * i) / (n - 1) : (w - PAD.right - axis.left) / 2);
  const y = (v: number): number => plotBottom - ((plotBottom - plotTop) * v) / top;
  const shapes: Shape[] = [...axis.shapes];
  let base = new Array<number>(n).fill(0);
  const marks: Shape[] = [];
  d.series.forEach((s, k) => {
    const paint = paintOf(s, k);
    const vals = s.values.map((v, i) => (stacked ? base[i]! + Math.max(0, num(v)) : v));
    const pts = vals.flatMap((v, i) => (v === null || v === undefined || !Number.isFinite(v) ? [] : [[x(i), y(v)] as const]));
    if (!pts.length) return;
    const line = pts.map(([px, py], j) => `${j ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('');
    if (kind !== 'line') {
      const floor = stacked ? base.map((b, i) => [x(i), y(b)] as const).reverse() : [[pts[pts.length - 1]![0], y(0)] as const, [pts[0]![0], y(0)] as const];
      marks.push({ kind: 'path', d: `${line}${floor.map(([px, py]) => `L${px.toFixed(1)},${py.toFixed(1)}`).join('')}Z`, fill: paint, opacity: stacked ? 0.55 : 0.16 });
    }
    marks.push({ kind: 'path', d: line, stroke: paint, width: 1.8 });
    if (stacked) base = vals.map((v) => num(v));
  });
  shapes.push(...marks, ...limitShapes(d, x, y), ...markShapes(d, x, plotTop, plotBottom), ...xLabels(d, x, w - axis.left, h));
  const columns: Column[] = d.labels.map((_, i) => ({ x: x(i), tip: tipAt(d, i) }));
  return { width: w, height: h, shapes, legend: legendOf(d), plot: { top: plotTop, bottom: plotBottom }, columns };
}

/** Bars and stacked bars: a slot per x stop, each series a bar side by side or one on another. */
function bars(kind: ChartKind, d: ChartData, w: number, h: number): Scene {
  const n = d.labels.length;
  const stacked = kind === 'stacked-bars';
  const tops = d.labels.map((_, i) => Math.max(limitAt(d, i), stacked ? d.series.reduce((a, s) => a + Math.max(0, num(s.values[i])), 0) : Math.max(0, ...d.series.map((s) => num(s.values[i])))));
  const top = niceTop(Math.max(...tops, 0) * 1.05);
  const totals = stacked && d.totals === true;
  const plotTop = PAD.top + (totals ? FONT : 0);
  const plotBottom = h - PAD.bottom;
  const axis = yAxis(d, top, w, plotTop, plotBottom);
  const slot = (w - PAD.right - axis.left) / Math.max(1, n);
  const y = (v: number): number => ((plotBottom - plotTop) * v) / top;
  const shapes: Shape[] = [...axis.shapes];
  const columns: Column[] = [];
  d.labels.forEach((_, i) => {
    const tip = tipAt(d, i);
    const own = barMeans(d, i)?.paint;
    const x0 = axis.left + slot * i;
    columns.push({ x: x0 + slot / 2, tip });
    let acc = 0;
    const each = stacked ? slot * 0.68 : (slot * 0.72) / Math.max(1, d.series.length);
    d.series.forEach((s, k) => {
      const v = Math.max(0, num(s.values[i]));
      const bh = y(v);
      const bx = stacked ? x0 + slot * 0.16 : x0 + slot * 0.14 + each * k;
      const box = { x: bx, y: plotBottom - y(acc) - bh, w: Math.max(1, each - (stacked ? 0 : 1)), h: Math.max(0, bh) };
      const lines = s.hatch ? hatchPath(box.x, box.y, box.w, box.h, HATCH) : '';
      // A striped bar too thin for a stripe is drawn whole, so it is still seen.
      if (lines) shapes.push({ kind: 'path', d: lines, stroke: own ?? paintOf(s, k), width: 1.5, tip });
      else shapes.push({ kind: 'rect', ...box, fill: own ?? paintOf(s, k), rx: 1.5, tip });
      if (stacked) acc += v;
    });
  });
  const mid = (i: number): number => axis.left + slot * i + slot / 2;
  if (totals) shapes.push(...totalShapes(d, tops, mid, slot, (v) => plotBottom - y(v)));
  shapes.push(...limitShapes(d, mid, (v) => plotBottom - y(v), slot / 2), ...markShapes(d, mid, plotTop, plotBottom), ...xLabels(d, mid, w - axis.left, h, true));
  return { width: w, height: h, shapes, legend: legendOf(d), plot: { top: plotTop, bottom: plotBottom }, columns };
}

/** What each stack adds up to, over it. The tallest is named first; one that would run into a name already drawn, or into a taller bar beside it, is left to the tip. */
function totalShapes(d: ChartData, sums: readonly number[], x: (i: number) => number, slot: number, y: (v: number) => number): Shape[] {
  const drawn: { readonly x: number; readonly y: number; readonly half: number }[] = [];
  return sums.map((v, i) => ({ v, i })).filter((s) => s.v > 0).sort((a, b) => b.v - a.v).flatMap(({ v, i }): Shape[] => {
    const text = valueText(d, v);
    const at = { x: x(i), y: y(v) - 4, half: text.length * FONT * 0.31 + 1 };
    const meets = drawn.some((o) => Math.abs(o.x - at.x) < o.half + at.half + 2 && Math.abs(o.y - at.y) < FONT);
    const reach = at.half - slot * 0.66;
    const blocked = reach > 0 && [i - 1, i + 1].some((k) => (sums[k] ?? 0) > 0 && y(sums[k]!) < at.y);
    if (meets || blocked) return [];
    drawn.push(at);
    return [{ kind: 'text', x: at.x, y: at.y, text, size: FONT, fill: INK2, anchor: 'middle' }];
  });
}

/** The x axis's labels: as many as fit, always the first and the last. */
function xLabels(d: ChartData, x: (i: number) => number, room: number, h: number, centred = false): Shape[] {
  const n = d.labels.length;
  const shown = shownLabels(n, room, centred ? Math.max(LABEL_EACH / 2, Math.max(...d.labels.map((l) => l.length)) * FONT * 0.62) : LABEL_EACH);
  return d.labels.flatMap((l, i): Shape[] => (shown.has(i) ? [{ kind: 'text', x: x(i), y: h - 6, text: l, size: FONT, fill: MUTED, anchor: centred || n === 1 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }] : []));
}

/** Bars laid sideways, one a row, longest first as given: a label, the bar, and its number. */
function sideways(d: ChartData, w: number): Scene {
  const s = d.series[0];
  const values = d.labels.map((_, i) => num(s?.values[i]));
  const most = Math.max(...values, 0) || 1;
  const labelW = Math.min(w * 0.38, Math.max(...d.labels.map((l) => l.length)) * FONT * 0.6 + 8);
  const valueW = 52;
  const row = 24;
  const shapes: Shape[] = [];
  d.labels.forEach((l, i) => {
    const y = i * row;
    const v = values[i]!;
    const bw = ((w - labelW - valueW) * v) / most;
    const own = barMeans(d, i);
    const tip: Tip = { title: l, rows: d.series.map((ss, k) => ({ name: ss.name, paint: paintOf(ss, k), ...marked(ss), ...own, value: say(d, ss.values[i]) })) };
    shapes.push({ kind: 'text', x: labelW - 8, y: y + row / 2 + 3.5, text: l, size: FONT, fill: INK2, anchor: 'end' });
    shapes.push({ kind: 'rect', x: labelW, y: y + 5, w: w - labelW - valueW, h: row - 10, fill: LINE, rx: 3 });
    shapes.push({ kind: 'rect', x: labelW, y: y + 5, w: Math.max(2, bw), h: row - 10, fill: own?.paint ?? (s ? paintOf(s, 0) : seriesPaint(0)), rx: 3, tip });
    shapes.push({ kind: 'text', x: w, y: y + row / 2 + 3.5, text: say(d, s?.values[i]), size: FONT, fill: INK2, anchor: 'end', weight: 600 });
  });
  return { width: w, height: d.labels.length * row, shapes, legend: [] };
}

const legendOf = (d: ChartData) => [...(d.series.length > 1 || d.limits?.length ? d.series.map((s, k) => ({ name: s.name, paint: paintOf(s, k), ...marked(s) })) : []), ...(d.limits ?? []).map((s) => ({ name: s.name, paint: limitPaint(s) }))];

/** A chart along an x axis, at `w` by `h`; sideways bars take a row each and set their own height. */
export function cartesian(kind: ChartKind, d: ChartData, w: number, h: number): Scene {
  if (kind === 'hbars') return sideways(d, w);
  if (kind === 'bars' || kind === 'stacked-bars') return bars(kind, d, w, h);
  return along(kind, d, w, h);
}
