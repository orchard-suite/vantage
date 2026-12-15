/**
 * A chart on a slide (VAN-3035): bars, one slot a label, or a trend, a line
 * a series along the labels, with its numbers, labels, and legend.
 */
import { RULES } from './style.ts';
import type { Region, SlideContent, SlideTone } from './slide-types.ts';
import { UNBOUNDED, type Placer } from './slide-placer.ts';

const S = RULES.slide;

/** The tone of each series: the accent first, then the ink, then the muted ink. */
const SERIES: readonly SlideTone[] = ['accent', 'ink', 'muted'];

/** A number as a chart says it: its places, then its unit. */
export function chartNumber(v: number, decimals?: number, unit?: string): string {
  const places = decimals ?? (Number.isInteger(v) ? 0 : Math.abs(v) < 10 ? 1 : 0);
  return `${v.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places })}${unit ?? ''}`;
}

export function chart(c: SlideContent, r: Region, p: Placer): void {
  const ch = c.chart;
  if (!ch) return;
  let top = r.y;
  const said = [...(ch.title ? [ch.title] : []), ...c.paragraphs].join(' ');
  if (said) {
    const caption = p.wrap('caption', said, S.caption, 'regular', r.w, S.captionLine, S.titleLines);
    top += p.text(r.x, top, caption, S.caption, 'regular', 'muted') + S.captionGap;
  }
  const series = ch.series.slice(0, S.maxSeries);
  if (ch.series.length > S.maxSeries) p.crowded('series', ch.series.length, S.maxSeries);
  const max = ch.type === 'bars' ? S.maxBars : S.maxPoints;
  const labels = ch.labels.slice(0, max);
  if (ch.labels.length > max) p.crowded(ch.type === 'bars' ? 'bars' : 'points', ch.labels.length, max);
  if (!labels.length || !series.length) return;
  const legendH = series.length > 1 ? S.chartLabel * S.chartLabelLine + S.chartGap : 0;
  const labelH = S.chartLabel * S.chartLabelLine * S.chartLabelLines + S.chartGap;
  const valueH = S.chartValue * S.chartLabelLine + S.chartGap;
  const plot: Region = { x: r.x, y: top + valueH, w: r.w, h: r.y + r.h - top - valueH - labelH - legendH };
  if (plot.h < S.chartMinPlot) {
    p.over('chart', said, 0);
    return;
  }
  const values = series.flatMap((s) => s.values.slice(0, labels.length)).filter((v): v is number => v !== null && Number.isFinite(v));
  const hi = Math.max(0, ...values);
  // A trend whose numbers stand far from zero starts a little under its least, so its shape shows.
  const least = Math.min(...values);
  const lo = ch.type === 'trend' && least > 0 && least > hi / 2 ? least - (hi - least) * 0.25 : Math.min(0, least);
  const span = hi - lo || 1;
  const yOf = (v: number): number => plot.y + plot.h - ((v - lo) / span) * plot.h;
  const slot = plot.w / labels.length;
  const say = (v: number): string => chartNumber(v, ch.decimals, ch.unit);
  if (ch.type === 'bars') {
    const w = (slot * S.chartBar) / series.length;
    labels.forEach((_l, i) => {
      series.forEach((s, k) => {
        const v = s.values[i];
        if (v === null || v === undefined || !Number.isFinite(v)) return;
        const x = plot.x + i * slot + (slot - w * series.length) / 2 + k * w;
        const y0 = yOf(Math.max(0, lo)), y1 = yOf(v);
        p.items.push({ kind: 'bar', x, y: Math.min(y0, y1), w, h: Math.max(1, Math.abs(y0 - y1)), tone: SERIES[k]! });
        if (series.length === 1) p.text(x + w / 2, Math.min(y0, y1) - valueH + S.chartGap / 2, p.fit(say(v), S.chartValue, 'semibold', slot, 1, S.chartLabelLine), S.chartValue, 'semibold', 'ink', 'middle');
      });
    });
  } else {
    const step = labels.length > 1 ? plot.w / (labels.length - 1) : 0;
    series.forEach((s, k) => {
      const points = s.values.slice(0, labels.length).flatMap((v, i) => (v === null || !Number.isFinite(v) ? [] : [{ x: plot.x + i * step, y: yOf(v) }]));
      if (!points.length) return;
      p.items.push({ kind: 'line', points, tone: SERIES[k]! });
      const last = s.values.slice(0, labels.length).filter((v): v is number => v !== null && Number.isFinite(v)).pop()!;
      const end = points[points.length - 1]!;
      p.text(end.x, end.y - valueH, p.fit(say(last), S.chartValue, 'semibold', slot * 2, 1, S.chartLabelLine), S.chartValue, 'semibold', SERIES[k]!, labels.length > 1 ? 'end' : 'start');
    });
  }
  p.items.push({ kind: 'rule', x: plot.x, y: yOf(Math.max(0, lo)), w: plot.w, h: S.chartBase, tone: 'muted' });
  // A trend with many points names only some, evenly, always the first and the last.
  const every = ch.type === 'trend' ? Math.max(1, Math.ceil(labels.length / 8)) : 1;
  const labelY = plot.y + plot.h + S.chartGap;
  labels.forEach((l, i) => {
    if (i % every && i !== labels.length - 1) return;
    const x = ch.type === 'bars' ? plot.x + i * slot + slot / 2 : plot.x + i * (labels.length > 1 ? plot.w / (labels.length - 1) : 0);
    const anchor = ch.type === 'bars' ? 'middle' : i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle';
    const width = ch.type === 'bars' ? slot - S.chartGap / 2 : slot * every;
    p.text(x, labelY, p.fit(l, S.chartLabel, 'regular', width, S.chartLabelLines, S.chartLabelLine), S.chartLabel, 'regular', 'muted', anchor);
  });
  if (legendH) {
    let x = plot.x;
    const y = r.y + r.h - S.chartLabel * S.chartLabelLine;
    series.forEach((s, k) => {
      p.items.push({ kind: 'bar', x, y: y + (S.chartLabel * S.chartLabelLine - S.chartSwatch) / 2, w: S.chartSwatch, h: S.chartSwatch, tone: SERIES[k]! });
      const name = p.fit(s.name, S.chartLabel, 'regular', r.w / series.length - S.chartSwatch - S.chartGap * 2, 1, S.chartLabelLine);
      p.text(x + S.chartSwatch + S.chartGap / 2, y, name, S.chartLabel, 'regular', 'muted');
      x += S.chartSwatch + S.chartGap + name.width + S.chartGap * 2;
    });
  }
}
