/** What a chart draws (VAN-5072): labels along x, a series of values for each, and how a number reads. */

import type { Meaning } from './meaning.ts';
import type { Light } from './scene.ts';

/** The kinds of chart a panel picks from. */
export const CHART_KINDS = ['line', 'area', 'stacked-area', 'bars', 'stacked-bars', 'hbars', 'pie', 'donut', 'heatmap'] as const;
export type ChartKind = (typeof CHART_KINDS)[number];

/** Each kind as a person picks it. */
export const CHART_WORD: Readonly<Record<ChartKind, string>> = { line: 'Line', area: 'Area', 'stacked-area': 'Stacked area', bars: 'Bars', 'stacked-bars': 'Stacked bars', hbars: 'Bars, sideways', pie: 'Pie', donut: 'Donut', heatmap: 'Heat map' };

export interface ChartSeries {
  readonly name: string;
  /** One value for each label; null where it has none. */
  readonly values: readonly (number | null)[];
  /** Its own color, a CSS color, in place of the next in the chart's order, so a legend means the same thing every day. */
  readonly paint?: string;
  /** What it means, where its color says so (`meaning.ts`). */
  readonly light?: Light;
  /** Drawn striped, for a part known by its size alone. */
  readonly hatch?: boolean;
}

export interface ChartData {
  /** The stops along x: days, months, or names. */
  readonly labels: readonly string[];
  /** What each label means, where a chart draws a mark for each label: a slice, or a bar of a chart of one series. */
  readonly means?: readonly (Meaning | undefined)[];
  readonly series: readonly ChartSeries[];
  /** What a number is held to, such as its budget: each a dashed line along x, never a series of its own. */
  readonly limits?: readonly ChartSeries[];
  /** A moment along x worth a line of its own, such as a release: a dashed line at stop `at` with its name. */
  readonly marks?: readonly { readonly at: number; readonly name: string }[];
  /** Said after each number, such as `%` or ` ms`. */
  readonly unit?: string;
  /** Said before each number, such as `$`. */
  readonly prefix?: string;
  readonly decimals?: number;
  /** A tip reads each number in full, not shortened, and leaves out a series with nothing there. */
  readonly exact?: boolean;
  /** Each stacked bar says what it adds up to, over it, where the number has room. */
  readonly totals?: boolean;
  /** What each stop's tip is titled, in place of its label. */
  readonly tips?: readonly string[];
}

export const isChartKind = (k: string): k is ChartKind => (CHART_KINDS as readonly string[]).includes(k);
