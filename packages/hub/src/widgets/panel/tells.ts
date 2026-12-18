/**
 * A panel's own words (VAN-5072): what its result says of itself, read from
 * the columns its view names, whatever the source. `caption` is the first
 * row's text under a number, or a line under rows; `delta` the first row's
 * text beside a number, as its change; `light` the column whose value picks
 * a light by `tones`; `target` the column a chart draws as a dashed line;
 * `colors` a stacked chart's series' own colors. A column the result lacks
 * is refused, naming the columns it has. Pure.
 */
import { LIGHT_PAINT, TARGET, type ChartSeries, type Light } from '@vantage/render/chart';
import { badRequest } from '../../http.ts';
import { cellText, numberOf, numberText, type Frame, type FrameColumn } from './frame.ts';
import { TONES, type Tone } from './names.ts';
import type { PanelView } from './spec.ts';

/** The light each tone wears. */
export const TONE_LIGHT: Readonly<Record<Tone, Light>> = { good: 'ok', warn: 'look', bad: 'off', info: 'info' };

/** The words that read a column of the result. */
const COLUMN_TELLS = ['caption', 'delta', 'light', 'target'] as const;
type ColumnTell = (typeof COLUMN_TELLS)[number];

/** The columns a view's words read, so a source that picks its columns reads them too. */
export const toldColumns = (v: PanelView): string[] => COLUMN_TELLS.flatMap((t) => (v[t] !== undefined ? [v[t]!] : []));

/** Where each word's column sits in the frame. */
export type Told = Partial<Record<ColumnTell, number>>;

/** Each word's column in the frame, by its id or its title; one the result lacks is refused, naming the columns it has. */
export function toldOf(f: Pick<Frame, 'columns'>, v: PanelView): Told {
  const out: Told = {};
  for (const t of COLUMN_TELLS) {
    const id = v[t];
    if (id === undefined) continue;
    const i = f.columns.findIndex((c) => c.id === id || c.title === id);
    if (i < 0) throw badRequest(`${t}: the panel's result has no column "${id}"; it has ${f.columns.map((c) => c.id).join(', ') || 'none'}`);
    out[t] = i;
  }
  return out;
}

/** Refuses a word read from a row where the source adds every row up: its column must be one the rows group by. */
export function refuseAddedUp(v: PanelView, group: readonly string[]): void {
  for (const t of ['caption', 'delta', 'light'] as const) {
    const id = v[t];
    if (id !== undefined && !group.includes(id)) throw badRequest(`${t}: ${id} is read from a row, and this panel adds its rows up${group.length ? ` by ${group.join(' and ')}` : ''}: name a column it groups by, or read rows with no total`);
  }
}

/** A change as it reads beside a number: an arrow up or down by its sign, kept as it is where it starts with one. */
export function deltaText(v: unknown, c?: FrameColumn): string | undefined {
  const n = numberOf(typeof v === 'boolean' ? null : v);
  if (n !== null) return n > 0 ? `▲ ${numberText(n, c?.money)}` : n < 0 ? `▼ ${numberText(-n, c?.money)}` : numberText(0, c?.money);
  const text = cellText(v, c?.money).trim();
  if (!text) return undefined;
  const signed = /^([+\-−])\s*(\d.*)$/.exec(text);
  return signed ? `${signed[1] === '+' ? '▲' : '▼'} ${signed[2]}` : text;
}

/** The light a cell wears by the view's tones, keyed by how it reads. */
export const toneOf = (v: PanelView, cell: unknown, c?: FrameColumn): Light | undefined => {
  const tone = v.tones?.[cellText(cell, c?.money) || 'None'];
  return tone ? TONE_LIGHT[tone] : undefined;
};

/** The view's tones as each value's light, for the column a table's dots read. */
export const tonesOf = (v: PanelView): Readonly<Record<string, Light>> => Object.fromEntries(Object.entries(v.tones ?? {}).map(([k, t]) => [k, TONE_LIGHT[t]]));

/** A color a view names: a tone's paint, or the hex color itself. */
const paintOf = (color: string): string => ((TONES as readonly string[]).includes(color) ? LIGHT_PAINT[TONE_LIGHT[color as Tone]] : color);

/** The series with the colors the view fixes, by each series' name. */
export const painted = (series: readonly ChartSeries[], v: PanelView): ChartSeries[] => series.map((s) => (v.colors?.[s.name] ? { ...s, paint: paintOf(v.colors[s.name]!) } : s));

/** The target's dashed line, at each stop: the most its rows say there. */
export function targetLine(name: string, stops: readonly string[], at: ReadonlyMap<string, readonly number[]>): ChartSeries {
  return { name, paint: TARGET, values: stops.map((x) => (at.get(x)?.length ? Math.max(...at.get(x)!) : null)) };
}

/** A frame without the column at `i`. */
export function without(f: Frame, i: number): Frame {
  const drop = <T,>(values: readonly T[]): T[] => values.filter((_, k) => k !== i);
  return { ...f, columns: drop(f.columns), rows: f.rows.map((r) => ({ ...r, values: drop(r.values) })) };
}

/** Orrery's shaped answer without the column a view reads as its caption, so the grid shows it only under itself. */
export function answerWithout(answer: unknown, id: string): unknown {
  if (typeof answer !== 'object' || answer === null) return answer;
  const a = answer as { readonly columns?: unknown; readonly rows?: unknown };
  if (!Array.isArray(a.columns) || !Array.isArray(a.rows)) return answer;
  const i = a.columns.findIndex((c: unknown) => typeof c === 'object' && c !== null && ((c as { id?: unknown }).id === id || (c as { title?: unknown }).title === id));
  if (i < 0) return answer;
  const drop = (values: readonly unknown[]): unknown[] => values.filter((_, k) => k !== i);
  return { ...a, columns: drop(a.columns), rows: a.rows.map((r: unknown) => (typeof r === 'object' && r !== null && Array.isArray((r as { values?: unknown }).values) ? { ...r, values: drop((r as { values: unknown[] }).values) } : r)) };
}
