/**
 * A panel's names (VAN-5072): how wide it sits, what it draws, how its
 * numbers add up, the hub's own numbers, and which source it reads. Pure:
 * the hub checks a panel by them (`spec.ts`), and the page draws by them.
 */
import { CHART_KINDS } from '@vantage/render/chart';
import type { Span } from '../kinds.ts';
import type { PanelSource, PanelView } from './spec.ts';

/** How wide a panel sits on a dashboard's twelve columns. */
export const WIDTHS = ['1/4', '1/3', '1/2', '2/3', '3/4', 'full'] as const;
export type Width = (typeof WIDTHS)[number];
export const WIDTH_SPAN: Readonly<Record<Width, Span>> = { '1/4': 3, '1/3': 4, '1/2': 6, '2/3': 8, '3/4': 9, full: 12 };
export const WIDTH_WORD: Readonly<Record<Width, string>> = { '1/4': 'Quarter', '1/3': 'Third', '1/2': 'Half', '2/3': 'Two thirds', '3/4': 'Three quarters', full: 'Full' };

/** The hub's own numbers a panel may show, each read as the person over the dashboard's time range. */
export const VANTAGE_METRICS = ['agent-runs', 'agent-runs-by-job', 'agent-runs-by-state', 'shipped'] as const;
export type VantageMetric = (typeof VANTAGE_METRICS)[number];
export const METRIC_WORD: Readonly<Record<VantageMetric, string>> = { 'agent-runs': 'Agent runs a day', 'agent-runs-by-job': 'Agent runs by job', 'agent-runs-by-state': 'Agent runs by how they ended', shipped: 'Items shipped a day' };

/** What a spend panel reads of a scope: this month as one number, its parts this month, each week by part, or building beside talking. */
export const SPEND_WHAT = ['month', 'parts', 'weeks', 'kinds'] as const;
export type SpendWhat = (typeof SPEND_WHAT)[number];
export const SPEND_WORD: Readonly<Record<SpendWhat, string>> = { month: 'This month so far', parts: 'Each part of it this month, beside its limit', weeks: 'Each week, by part', kinds: 'Building or talking, this month' };

/** What a panel draws: a chart, Orrery's grid, a table, a list, one number, the first row's numbers, a gauge, a bar for each row beside its limit, or one bar split in parts. */
export const SHOWS = ['grid', 'table', 'list', 'stat', 'headline', 'gauge', 'meters', 'share', ...CHART_KINDS] as const;
export type Show = (typeof SHOWS)[number];

/** How the values that share one x stop and one series add up. */
export const TOTALS = ['sum', 'avg', 'min', 'max', 'count', 'last'] as const;
export type Total = (typeof TOTALS)[number];

/** What a value of a panel's `light` column means, and what a `colors` entry may name in place of a hex color. */
export const TONES = ['good', 'warn', 'bad', 'info'] as const;
export type Tone = (typeof TONES)[number];

/** The views each of a panel's own words draws on (`caption`, `delta`, `light`, `target`, `colors`). */
export const TELLS_ON = {
  caption: ['stat', 'gauge', 'headline', 'table', 'list', 'grid'],
  delta: ['stat', 'gauge', 'headline'],
  light: ['stat', 'gauge', 'headline', 'table', 'list', 'grid'],
  target: ['bars', 'stacked-bars', 'line', 'area', 'meters'],
  colors: ['stacked-bars', 'stacked-area'],
} as const satisfies Readonly<Record<string, readonly Show[]>>;
export type Tell = keyof typeof TELLS_ON;

/** Which source a panel reads, by its one key. */
export type SourceKind = 'list' | 'trend' | 'query' | 'ask' | 'dataset' | 'vantage' | 'spend' | 'note' | 'items' | 'report';
export const sourceKind = (s: PanelSource): SourceKind => Object.keys(s)[0] as SourceKind;

/** What a source still lacks before it can be read, in words; nothing when it names what it reads. */
export function unpicked(s: PanelSource): string | undefined {
  if ('list' in s) return s.list.blueprints.length ? undefined : 'Pick a blueprint to see it.';
  if ('trend' in s) return !s.trend.blueprint ? 'Pick a blueprint to see it.' : !s.trend.field ? 'Pick a trend field to see it.' : undefined;
  if ('query' in s) return s.query ? undefined : 'Pick a saved query to see it.';
  if ('dataset' in s) return s.dataset ? undefined : 'Pick a dataset to see it.';
  if ('spend' in s) return s.spend.scope ? undefined : 'Pick a department to see it.';
  if ('items' in s) return s.items.query.trim() ? undefined : 'Write an item query to see it.';
  if ('report' in s) return !s.report.key ? 'Pick a report to see it.' : !s.report.section.trim() ? 'Name a section of it to see it.' : undefined;
  return undefined;
}

/** The y columns a view names, as a list. */
export const ysOf = (v: PanelView): readonly string[] => (v.y === undefined ? [] : typeof v.y === 'string' ? [v.y] : v.y);

const SPEND_VIEW: Readonly<Record<SpendWhat, PanelView>> = {
  month: { show: 'stat', y: 'usd', caption: 'pace' },
  parts: { show: 'meters', x: 'part', y: 'usd', target: 'limit' },
  weeks: { show: 'stacked-bars', x: 'week', y: 'usd', split: 'part' },
  kinds: { show: 'share', x: 'kind', y: 'usd' },
};

/** The view a source draws best when its panel names none: a trend's lines, a list's grid, a note as itself. */
export function viewFor(s: PanelSource): PanelView {
  const k = sourceKind(s);
  if (k === 'trend') return { show: 'line' };
  if ('vantage' in s) return { show: s.vantage === 'agent-runs-by-job' ? 'hbars' : s.vantage === 'agent-runs-by-state' ? 'donut' : 'bars' };
  if ('spend' in s) return SPEND_VIEW[s.spend.what];
  if (k === 'list') return { show: 'grid' };
  if (k === 'report') return { show: 'table' };
  return { show: 'table' };
}
