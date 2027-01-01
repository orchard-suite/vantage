/**
 * A heat map (VAN-5072): a row for each series, a cell for each label, as
 * strong as its value is of the most; an empty cell is faint, so a quiet
 * day reads as quiet and not as missing.
 */
import type { ChartData } from './data.ts';
import { shownLabels, valueText } from './scales.ts';
import { RULES } from '@vantage/layout/style';
import { INK, INK2, MUTED, type Paint, type Scene, type Shape } from './scene.ts';

const { font: FONT, heatRow: ROW } = RULES.panelChart;

export function heat(d: ChartData, w: number, paint: Paint): Scene {
  const labelW = Math.min(w * 0.34, Math.max(0, ...d.series.map((s) => s.name.length)) * FONT * 0.6 + 10);
  const n = Math.max(1, d.labels.length);
  const cw = (w - labelW) / n;
  const most = Math.max(0, ...d.series.flatMap((s) => s.values.map((v) => v ?? 0))) || 1;
  const shapes: Shape[] = [];
  d.series.forEach((s, j) => {
    const own = s.paint ?? paint;
    const y = j * ROW;
    shapes.push({ kind: 'text', x: labelW - 8, y: y + ROW / 2 + 3.5, text: s.name, size: FONT, fill: INK2, anchor: 'end' });
    d.labels.forEach((l, i) => {
      const v = s.values[i] ?? 0;
      shapes.push({ kind: 'rect', x: labelW + i * cw, y: y + 1, w: Math.max(1, cw - 2), h: ROW - 2, rx: 2, fill: v ? own : INK, opacity: v ? 0.25 + (0.75 * v) / most : 0.06, tip: { title: `${s.name}, ${l}`, rows: [{ name: s.name, paint: own, ...(s.light ? { light: s.light } : {}), value: valueText(d, v) }] } });
    });
  });
  const shown = shownLabels(d.labels.length, w - labelW, 56);
  const h = d.series.length * ROW + 16;
  d.labels.forEach((l, i) => shown.has(i) && shapes.push({ kind: 'text', x: labelW + i * cw + cw / 2, y: h - 2, text: l, size: FONT, fill: MUTED, anchor: 'middle' }));
  return { width: w, height: h, shapes, legend: [] };
}
