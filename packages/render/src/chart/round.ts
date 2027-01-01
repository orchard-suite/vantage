/**
 * Round charts and small ones (VAN-5072): a pie or a donut, its slices a
 * share each; a gauge, one number against its most; and a sparkline, a
 * number's recent shape with no axis.
 */
import type { ChartData } from './data.ts';
import type { Meaning } from './meaning.ts';
import { valueText } from './scales.ts';
import { INK, LINE2, MUTED, PANEL, seriesPaint, type Paint, type Scene, type Shape } from './scene.ts';

const arc = (cx: number, cy: number, r: number, a: number): readonly [number, number] => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
const f = (n: number): string => n.toFixed(2);

/** A pie, or with `hole` a donut: one slice for each label, as big as its share of the first series; the donut says the whole in its middle. */
export function pie(d: ChartData, size: number, hole: number): Scene {
  const meaning = (k: number): Meaning => d.means?.[k] ?? { paint: seriesPaint(k) };
  const values = d.labels.map((_, i) => Math.max(0, d.series[0]?.values[i] ?? 0));
  const whole = values.reduce((a, b) => a + b, 0) || 1;
  const cx = size / 2;
  const R = size / 2 - 2;
  const r = R * hole;
  let a = -Math.PI / 2;
  const shapes: Shape[] = [];
  values.forEach((v, k) => {
    if (!v) return;
    const da = (2 * Math.PI * v) / whole;
    const b = a + Math.min(da, 2 * Math.PI - 1e-4);
    const large = da > Math.PI ? 1 : 0;
    const [x0, y0] = arc(cx, cx, R, a);
    const [x1, y1] = arc(cx, cx, R, b);
    const inner = r > 0 ? (() => {
      const [x2, y2] = arc(cx, cx, r, b);
      const [x3, y3] = arc(cx, cx, r, a);
      return `L${f(x2)},${f(y2)}A${f(r)},${f(r)} 0 ${large} 0 ${f(x3)},${f(y3)}Z`;
    })() : `L${f(cx)},${f(cx)}Z`;
    const value = valueText(d, v);
    shapes.push({ kind: 'path', d: `M${f(x0)},${f(y0)}A${f(R)},${f(R)} 0 ${large} 1 ${f(x1)},${f(y1)}${inner}`, fill: meaning(k).paint, stroke: PANEL, width: 1.5, tip: { title: d.labels[k] ?? '', rows: [{ name: `${Math.round((100 * v) / whole)}%`, ...meaning(k), value }] } });
    a = b;
  });
  if (r > 0) {
    shapes.push({ kind: 'text', x: cx, y: cx + 4, text: valueText(d, whole), size: Math.max(14, size / 7), fill: INK, anchor: 'middle', weight: 600 });
    if (d.series[0]?.name) shapes.push({ kind: 'text', x: cx, y: cx + 4 + Math.max(12, size / 10), text: d.series[0].name, size: 10, fill: MUTED, anchor: 'middle' });
  }
  const legend = d.labels.map((name, k) => ({ name, ...meaning(k), value: `${valueText(d, values[k]!)} · ${Math.round((100 * values[k]!) / whole)}%` }));
  return { width: size, height: size, shapes, legend };
}

/** A gauge: an arc as far round as `value` is of `most`, the number in its middle, in the paint its light gives. */
export function gauge(value: number, most: number, paint: Paint, text: string, size: number): Scene {
  const r = size / 2 - 10;
  const cx = size / 2;
  const cy = size / 2 + 4;
  const p = Math.max(0, Math.min(1, most > 0 ? value / most : 0));
  const at = (q: number): readonly [number, number] => [cx + r * Math.cos(Math.PI * (1 - q)), cy - r * Math.sin(Math.PI * (1 - q))];
  const [x0, y0] = at(0);
  const [x1, y1] = at(1);
  const [xp, yp] = at(p);
  const shapes: Shape[] = [
    { kind: 'path', d: `M${f(x0)},${f(y0)}A${f(r)},${f(r)} 0 0 1 ${f(x1)},${f(y1)}`, stroke: LINE2, width: 10 },
    ...(p > 0 ? [{ kind: 'path', d: `M${f(x0)},${f(y0)}A${f(r)},${f(r)} 0 0 1 ${f(xp)},${f(yp)}`, stroke: paint, width: 10 } as const] : []),
    { kind: 'text', x: cx, y: cy - 6, text, size: Math.max(16, size / 7), fill: INK, anchor: 'middle', weight: 600 },
  ];
  return { width: size, height: Math.round(size * 0.62), shapes, legend: [] };
}

/** A sparkline: the values' shape, low to high, filled faintly beneath. */
export function spark(values: readonly (number | null)[], w: number, h: number, paint: Paint): Scene {
  const vs = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (vs.length < 2) return { width: w, height: h, shapes: [], legend: [] };
  const lo = Math.min(...vs);
  const span = Math.max(...vs) - lo || 1;
  const pts = vs.map((v, i) => [(w * i) / (vs.length - 1), h - 2 - ((h - 4) * (v - lo)) / span] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)},${f(y)}`).join('');
  return { width: w, height: h, shapes: [{ kind: 'path', d: `${line}L${w},${h}L0,${h}Z`, fill: paint, opacity: 0.14 }, { kind: 'path', d: line, stroke: paint, width: 1.5 }], legend: [] };
}
