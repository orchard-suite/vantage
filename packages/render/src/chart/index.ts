/**
 * The chart engine (VAN-5072). `drawChart` lays any kind out at a size;
 * the app draws the scene as React with hover, and `sceneSvg` draws it as
 * a picture. Pure.
 */
import type { ChartData, ChartKind } from './data.ts';
import { cartesian } from './cartesian.ts';
import { heat } from './heat.ts';
import { pie } from './round.ts';
import { HEAT, type Scene } from './scene.ts';

/** A chart of `kind` at `width` by `height`; a round chart is as tall as its width allows, and a heat map or sideways bars take a row a line. */
export function drawChart(kind: ChartKind, d: ChartData, width: number, height: number): Scene {
  if (kind === 'pie' || kind === 'donut') return pie(d, Math.min(width, height), kind === 'donut' ? 0.62 : 0);
  if (kind === 'heatmap') return heat(d, width, HEAT);
  return cartesian(kind, d, width, height);
}

export { CHART_KINDS, CHART_WORD, isChartKind, type ChartData, type ChartKind, type ChartSeries } from './data.ts';
export { compact, niceTop, valueText } from './scales.ts';
export { gauge, spark } from './round.ts';
export { LIGHT_PAINT, seriesPaint, TARGET, type Column, type Light, type LegendEntry, type Paint, type Scene, type Shape, type Tip } from './scene.ts';
export { meant, shaded, wordMeaning, type Meaning } from './meaning.ts';
export { sceneSvg } from './svg.ts';
