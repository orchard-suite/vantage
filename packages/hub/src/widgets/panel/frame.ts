/**
 * What every panel source answers (VAN-5072): a Frame, columns with what
 * their cells hold and how their numbers read, and rows. And what a panel
 * hands the page once its view has shaped the frame: the rows of a table,
 * the series of a chart, or one number with its light. Pure: the hub
 * shapes, and the page draws.
 */
import type { ChartData, Light, Meaning } from '@vantage/render/chart';
import type { Range } from '../../dashboards/range.ts';
import type { Meters, Share } from './meters.ts';
import type { Show } from './names.ts';

/** How a column of money reads: its currency, and whether it keeps the smallest unit. */
export interface Money {
  readonly kind: 'currency';
  readonly currency: string;
  readonly minor?: boolean | undefined;
  /** It reads in whole units, a little under one as less than one. */
  readonly whole?: boolean | undefined;
}

export interface FrameColumn {
  readonly id: string;
  readonly title: string;
  /** What its cells hold, as Orrery names it: number, datetime, trend, light, and the rest. */
  readonly kind?: string | undefined;
  readonly money?: Money | undefined;
  /** Its title is not said under its number: the panel's own title says it. */
  readonly quiet?: boolean | undefined;
  /** On a light: the id of the number column whose budget it judges, as Orrery names it (ORC-1015); absent when the frame leaves that number out. */
  readonly lights?: string | undefined;
  /** On a number held to a budget: each bound, one amount for every row or the column that holds each row's own, as Orrery names it (ORC-1015). */
  readonly budget?: Budget | undefined;
  /** What each value means, keyed by how the value reads, where its source says so (a field's own colors in Orrery). */
  readonly means?: Readonly<Record<string, Meaning>> | undefined;
  /** On the column a panel's view names as its `light`: the light each value wears, keyed by how the value reads; a value not named wears none. */
  readonly tones?: Readonly<Record<string, Light>> | undefined;
}

/** A bound of a number's budget: one amount, or the column that holds each row's own. */
export type Bound = number | { readonly column: string };
export interface Budget {
  readonly max?: Bound | undefined;
  readonly min?: Bound | undefined;
}

/** A cell that opens a page: an item, or one of the items linked to it. */
export interface LinkCell {
  readonly title: string;
  readonly href: string;
}

export const isLinkCell = (v: unknown): v is LinkCell => typeof v === 'object' && v !== null && 'href' in v && typeof v.href === 'string' && 'title' in v && typeof v.title === 'string';

export interface FrameRow {
  readonly key: string;
  /** Where the row opens: its entity in Orrery. */
  readonly href?: string;
  readonly values: readonly unknown[];
  /** The row it sits under, opened from it, where bars are drawn (`meters`). */
  readonly under?: string;
  /** Why it has no limit where the rows beside it do, said in place of its bar (`meters`). */
  readonly says?: string;
  /** Its bar is striped: money or work counted, whose use nobody told. */
  readonly hatch?: boolean;
}

/** A series a source names itself, in its order and its own color. */
export interface FrameSeries {
  readonly name: string;
  readonly paint: string;
  /** Drawn striped: a part known by its size alone. */
  readonly hatch?: boolean;
}

export interface Frame {
  readonly columns: readonly FrameColumn[];
  readonly rows: readonly FrameRow[];
  /** How many rows the source keeps, of which the frame holds the first. */
  readonly kept: number;
  /** The x stops a chart draws, in this order and every one, where the source orders them itself (a team's members first). */
  readonly order?: readonly string[];
  /** The series, or the parts of one bar, in the source's own order and colors, each drawn even with nothing in it. */
  readonly series?: readonly FrameSeries[];
  /** What a stop's tip is titled, by the stop, where that is more than its label. */
  readonly said?: Readonly<Record<string, string>>;
  /** Each stack of its chart says what it adds up to, over it. */
  readonly totals?: boolean;
  /** What the rows add up to is called, where the source says they are all of it (`meters`). */
  readonly total?: string;
}

/** One number as a panel shows it: as text, its light where its source gives one, and its recent shape. */
export interface PanelStat {
  readonly text: string;
  readonly value: number | null;
  readonly light?: Light;
  readonly spark?: readonly (number | null)[];
  /** What the number is, under it. */
  readonly caption?: string;
  /** What the panel's own data says of it, a line under it (`caption` on the view). */
  readonly line?: string;
  /** Its change, beside it (`delta` on the view). */
  readonly delta?: string;
  /** The words its light says, where the panel's own data picked the light (`light` on the view); else the light's own word. */
  readonly lightWord?: string;
  /** A gauge's most. */
  readonly max?: number;
}

/** The light column that judges a number column: the one Orrery names for it, else, where Orrery names none, the frame's only light. A number with no budget has none. */
export function lightColumn(f: Pick<Frame, 'columns'>, number: string): number {
  const named = f.columns.findIndex((c) => c.kind === 'light' && c.lights === number);
  if (named >= 0) return named;
  const free = f.columns.flatMap((c, i) => (c.kind === 'light' && c.lights === undefined ? [i] : []));
  return free.length === 1 && !f.columns.some((c) => c.kind === 'light' && c.lights !== undefined) ? free[0]! : -1;
}

/** A panel as the page draws it. */
export interface PanelData {
  /** What its source is called: the blueprint, the saved query, the metric. */
  readonly name: string;
  /** Where all of it opens: its page in Orrery. */
  readonly href?: string;
  readonly show: Show;
  readonly range: Range;
  /** The range cut what it shows, so its head says which range. */
  readonly ranged?: boolean;
  /** The range that cut it is the panel's own, so the page's range never moves it. */
  readonly own?: boolean;
  readonly frame?: Frame;
  readonly chart?: ChartData;
  readonly stat?: PanelStat;
  /** The first row's numbers, each large with its light (VAN-5064 point 2). */
  readonly headline?: readonly PanelStat[];
  /** A bar for each row, beside its limit or as its part of all. */
  readonly meters?: Meters;
  /** One bar split in its parts. */
  readonly share?: Share;
  /** A note's Markdown, or a report section's. */
  readonly note?: string;
  /** What its head says in place of the range: the edition a report section is read from. */
  readonly hint?: string;
  /** Orrery's own answer, for Orrery's grid (ORC-5013): a shaped query answer, and each column's share of values for its chips. */
  readonly grid?: { readonly answer: unknown; readonly distribution?: unknown };
  /** A line under a table, a list, or the grid: what the panel's own data says of it (`caption` on the view). */
  readonly caption?: string;
  /** Why it shows nothing, in plain words, where its source answered no rows. */
  readonly empty?: string;
}

/** A light in words, as a table cell says it. */
export const LIGHT_WORD: Readonly<Record<Light, string>> = { ok: 'On track', look: 'Worth a look', off: 'Off track', info: 'Of note' };

/** Orrery's light as a panel paints it. */
export function lightOf(v: unknown): Light | undefined {
  return v === 'on_track' ? 'ok' : v === 'look' ? 'look' : v === 'off_track' ? 'off' : undefined;
}

/** A number as Orrery's page shows it: money in its currency, anything else grouped with at most two decimals. */
/** How a currency's values scale to whole units, and the symbol said before them. */
export function moneyOf(money: Money): { readonly scale: number; readonly symbol: string } {
  const f = new Intl.NumberFormat('en-US', { style: 'currency', currency: money.currency });
  const digits = f.resolvedOptions().maximumFractionDigits ?? 2;
  return { scale: money.minor ? 10 ** digits : 1, symbol: f.formatToParts(0).find((p) => p.type === 'currency')?.value ?? '' };
}

export function numberText(n: number, money?: Money, whole = false): string {
  if (!money) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const amount = n / moneyOf(money).scale;
  if (money.whole) return amount > 0 && amount < 1 ? `<${moneyOf(money).symbol}1` : new Intl.NumberFormat('en-US', { style: 'currency', currency: money.currency, maximumFractionDigits: 0 }).format(amount);
  // A large amount read at a glance drops its cents.
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: money.currency, ...(whole && Math.abs(amount) >= 100 ? { maximumFractionDigits: 0 } : {}) }).format(amount);
}

/** A cell as text: a list joined, an empty value blank, a number as Orrery shows it, a trend as its newest point. */
export function cellText(v: unknown, money?: Money): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return numberText(v, money);
  // Yes or no, as Orrery names them when it adds a column up, so a chart says the same words either way.
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.map((x) => cellText(x, money)).filter(Boolean).join(', ');
  if (isTrend(v)) {
    const last = v.points[v.points.length - 1];
    return last ? numberText(last.value, money) : '';
  }
  if (typeof v === 'object') return 'title' in v && typeof v.title === 'string' ? v.title : JSON.stringify(v);
  return String(v);
}

/** A trend field's value, as Orrery keeps it. */
export interface TrendValue {
  readonly points: readonly { readonly at: string; readonly value: number }[];
  readonly unit?: string;
}

export const isTrend = (v: unknown): v is TrendValue => typeof v === 'object' && v !== null && 'points' in v && Array.isArray(v.points);

/** A cell as a number, where it is one. */
export function numberOf(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  if (typeof v === 'boolean') return v ? 1 : 0;
  return null;
}
