/**
 * The chart engine (VAN-5072): a chart laid out as shapes in plain
 * TypeScript, with no drawing of its own. The app draws a scene as React
 * and adds hover; anything that wants a picture draws it as SVG
 * (`sceneSvg`). Every color is a CSS variable the tokens write
 * (`tokens.ts`), so a chart follows the reader's look.
 */
import { CHART_SERIES } from '../tokens.ts';

/** A color: a CSS variable, such as `var(--path-blue)`. */
export type Paint = string;

/** What a mark says when the reader points at it. */
export interface Tip {
  readonly title: string;
  readonly rows: readonly { readonly name: string; readonly paint: Paint; readonly hatch?: boolean; readonly light?: Light; readonly value: string }[];
}

export type Shape =
  | { readonly kind: 'rect'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly fill: Paint; readonly opacity?: number; readonly rx?: number; readonly tip?: Tip }
  | { readonly kind: 'path'; readonly d: string; readonly fill?: Paint; readonly stroke?: Paint; readonly width?: number; readonly opacity?: number; readonly dash?: boolean; readonly tip?: Tip }
  | { readonly kind: 'line'; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number; readonly stroke: Paint; readonly width?: number; readonly dash?: boolean }
  | { readonly kind: 'text'; readonly x: number; readonly y: number; readonly text: string; readonly size: number; readonly fill: Paint; readonly anchor?: 'start' | 'middle' | 'end'; readonly weight?: number };

/** One stop along a chart's x axis, for hover: where it is, its label, and each series' value there. */
export interface Column {
  readonly x: number;
  readonly tip: Tip;
}

export interface LegendEntry {
  readonly name: string;
  readonly paint: Paint;
  readonly hatch?: boolean;
  /** What it means, where its color says so: its mark carries a sign too, so color is never the only cue. */
  readonly light?: Light;
  /** What it adds up to, where the chart says so beside its name (a pie's share). */
  readonly value?: string;
}

/** A chart laid out at one size: its shapes in drawing order, its legend, and its hover stops. */
export interface Scene {
  readonly width: number;
  readonly height: number;
  readonly shapes: readonly Shape[];
  readonly legend: readonly LegendEntry[];
  /** The plot's top and bottom, where a hover line runs. */
  readonly plot?: { readonly top: number; readonly bottom: number };
  readonly columns?: readonly Column[];
}

/** A box drawn striped: its edge, and slanted lines cut to it. */
export function hatchPath(x: number, y: number, w: number, h: number, step: number): string {
  if (w <= 1 || h <= 1) return '';
  const [l, t, r, b] = [x + 0.5, y + 0.5, x + w - 0.5, y + h - 0.5];
  const n = (v: number): string => v.toFixed(1);
  const lines: string[] = [];
  // Each line rises to the right: x + y holds along it.
  for (let c = l + t + step; c < r + b; c += step) lines.push(`M${n(Math.max(l, c - b))},${n(Math.min(b, c - l))}L${n(Math.min(r, c - t))},${n(Math.max(t, c - r))}`);
  return `M${n(l)},${n(t)}H${n(r)}V${n(b)}H${n(l)}Z${lines.join('')}`;
}

export const INK: Paint = 'var(--ink)';
export const INK2: Paint = 'var(--ink2)';
export const MUTED: Paint = 'var(--muted)';
export const LINE: Paint = 'var(--line)';
export const LINE2: Paint = 'var(--line2)';
export const PANEL: Paint = 'var(--panel)';

/** The paint of the series at `i`: the families in their chart order, around again past the last. */
export const seriesPaint = (i: number): Paint => `var(--series-${(i % CHART_SERIES.length) + 1})`;

/** The paint of a heat map's cells. */
export const HEAT: Paint = 'var(--path-pink)';

/** The paint of a line a number is held to, such as its budget. */
export const LIMIT: Paint = 'var(--health-off)';

/** The paint of a line a number should reach, its target. */
export const TARGET: Paint = INK2;

/** A light's paint: on track, worth a look, off track, and a light that only informs. */
export const LIGHT_PAINT = { ok: 'var(--health-ok)', look: 'var(--health-risk)', off: 'var(--health-off)', info: 'var(--sev-low)' } as const;
export type Light = keyof typeof LIGHT_PAINT;
