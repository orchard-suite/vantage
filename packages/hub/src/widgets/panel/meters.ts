/**
 * Two drawings of a frame's numbers (VAN-5072). `meters` is a bar for each
 * row: how much of its limit it used where the `target` column holds one,
 * else its part of all, with the rows that sit under a row opened from it.
 * `share` is one bar split in its parts. Pure.
 */
import { seriesPaint, shaded, type Light } from '@vantage/render/chart';
import { meaningOf } from './meanings.ts';
import { cellText, numberOf, type Frame, type FrameColumn, type FrameRow } from './frame.ts';
import { ysOf } from './names.ts';
import type { PanelView } from './spec.ts';

export interface Meter {
  readonly key: string;
  readonly name: string;
  readonly text: string;
  /** How far its bar runs, 0 to 100; absent where words stand in its place. */
  readonly bar?: number;
  readonly hatch?: boolean;
  readonly says?: string;
  /** Its limit, or its part of all, in words. */
  readonly beside: string;
  /** What a reader who points at it is told. */
  readonly tip: string;
  readonly rows?: readonly Meter[];
}

export interface Meters {
  /** What each column holds: the name, the bar, the number, and what stands beside it. */
  readonly head: readonly [string, string, string, string];
  readonly rows: readonly Meter[];
  readonly total?: { readonly name: string; readonly text: string };
}

export interface Share {
  readonly parts: readonly { readonly name: string; readonly text: string; readonly part: number; readonly paint: string; readonly hatch?: boolean; readonly light?: Light }[];
}

const numbers = (c: FrameColumn): boolean => c.kind === 'number' || c.kind === 'integer' || c.money !== undefined;

/** The column that names each row, and the one of its number: as the view names them, else the first of each. */
function columnsOf(f: Frame, v: PanelView, not?: number): { readonly name: number; readonly number: number } {
  const at = (id: string | undefined): number => (id === undefined ? -1 : f.columns.findIndex((c) => c.id === id || c.title === id));
  const y = at(ysOf(v)[0]);
  const x = at(v.x);
  return { name: x >= 0 ? x : Math.max(0, f.columns.findIndex((c) => !numbers(c))), number: y >= 0 ? y : f.columns.findIndex((c, i) => numbers(c) && i !== not) };
}

const percent = (n: number, of: number): number => (of > 0 ? Math.round((100 * n) / of) : 0);
/** How far a bar runs: never past its end, and a little for anything at all. */
const run = (n: number, of: number): number => (n > 0 && of > 0 ? Math.min(100, Math.max(1, (100 * n) / of)) : 0);

/** How many rows it draws when the view names none. */
const MOST_ROWS = 40;

export function metersOf(f: Frame, v: PanelView, limitAt?: number): Meters {
  const at = columnsOf(f, v, limitAt);
  const text = (n: number | null, i: number): string => (n === null ? '' : `${cellText(n, f.columns[i]?.money)}${v.unit ?? ''}`);
  const value = (r: FrameRow): number => numberOf(r.values[at.number]) ?? 0;
  const limitOf = (r: FrameRow): number | null => (limitAt === undefined ? null : numberOf(r.values[limitAt]));
  const top = f.rows.filter((r) => r.under === undefined).slice(0, v.rows ?? MOST_ROWS);
  const limited = top.some((r) => limitOf(r) !== null);
  const all = f.rows.reduce((n, r) => (r.under === undefined ? n + value(r) : n), 0);
  const most = Math.max(0, ...top.map(value));
  const line = (r: FrameRow, inner: boolean): Meter => {
    const n = value(r);
    const limit = limited ? limitOf(r) : null;
    const name = cellText(r.values[at.name], f.columns[at.name]?.money) || r.key;
    const said = text(n, at.number);
    const unheld = limited && limit === null;
    const rows = inner ? [] : f.rows.filter((x) => x.under === r.key).map((x) => line(x, true));
    return {
      key: r.key,
      name,
      text: said,
      ...(unheld ? (r.says ? { says: r.says } : {}) : { bar: run(n, limit ?? most), ...(r.hatch ? { hatch: true } : {}) }),
      beside: limit !== null ? `${percent(n, limit)}% of ${text(limit, limitAt!)}` : unheld ? 'no limit here' : inner ? '' : `${percent(n, all)}%`,
      tip: `${name}: ${said}${limit !== null ? ` of its ${text(limit, limitAt!)} limit` : ''}`,
      ...(rows.length ? { rows } : {}),
    };
  };
  return {
    head: [f.columns[at.name]?.title ?? '', limited ? 'Bar: how much of its limit is used' : '', f.columns[at.number]?.title ?? '', limited ? f.columns[limitAt!]!.title : 'Part of all'],
    rows: top.map((r) => line(r, false)),
    ...(f.total !== undefined ? { total: { name: f.total, text: text(all, at.number) } } : {}),
  };
}

export function shareOf(f: Frame, v: PanelView): Share {
  const at = columnsOf(f, v);
  const rows = f.rows.slice(0, v.rows ?? 8).map((r) => ({ name: cellText(r.values[at.name], f.columns[at.name]?.money) || r.key, n: Math.max(0, numberOf(r.values[at.number]) ?? 0) }));
  const all = rows.reduce((n, r) => n + r.n, 0);
  const own = rows.map((r) => f.series?.find((x) => x.name === r.name));
  const means = shaded(rows.map((r, i) => meaningOf(r.name, v, f.columns[at.name], own[i])));
  return {
    parts: rows.map((r, i) => {
      return { name: r.name, text: `${cellText(r.n, f.columns[at.number]?.money)}${v.unit ?? ''}`, part: percent(r.n, all), paint: seriesPaint(i), ...means[i], ...(own[i]?.hatch ? { hatch: true } : {}) };
    }),
  };
}
