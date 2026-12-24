/**
 * How a live card reads a call's rows (ORC-0085): what each column holds,
 * so the grid draws it as Orrery's does (numbers at the right, a short set
 * of repeated values as chips, a long code in mono), how each column of
 * chips shares out every row, and the rows in the order and groups a
 * person picked in the Rows drawer.
 */
import type { ToolCell } from '../../../../hub/src/sprout/contract.ts';
import type { CallRows } from './tool-card.ts';

/** What a column holds: numbers, ids (numbers read as names), a few repeated values, one value in every row, long codes, or words. */
export type ColumnKind = 'number' | 'id' | 'chip' | 'one' | 'code' | 'text';

const NUMBER = /^-?\d+(\.\d+)?$/;
const DATE = /^\d{1,4}[/-]\d{1,2}[/-]\d{1,4}/;
const CODE = /^[A-Z0-9_]{12,}$/;

const filled = (c: ToolCell | undefined): c is string | number | boolean => c !== null && c !== undefined && c !== '';
export const cellWords = (c: ToolCell | undefined): string => (filled(c) ? String(c) : '');

/** What each column holds, read from every row. A date is never a chip: each day reads as its own value. */
export function columnKinds(d: Pick<CallRows, 'columns' | 'rows'>): ColumnKind[] {
  return d.columns.map((name, i) => {
    const vals = d.rows.map((r) => r[i]).filter(filled).map(String);
    const distinct = new Set(vals);
    if (vals.length && vals.every((x) => NUMBER.test(x))) return /id$/i.test(name) ? 'id' : 'number';
    if (distinct.size === 1 && vals.length >= 4) return 'one';
    if (vals.length && vals.every((x) => DATE.test(x))) return 'text';
    if (vals.length >= 4 && distinct.size >= 2 && distinct.size <= 5 && distinct.size < vals.length / 2 && [...distinct].every((x) => x.length <= 24)) return 'chip';
    if (vals.length && vals.every((x) => CODE.test(x))) return 'code';
    return 'text';
  });
}

/** Whether a column's cells sit at the right. */
export const atEnd = (k: ColumnKind): boolean => k === 'number' || k === 'id';

/** One column of chips: how its values share out every row, the most common first; an empty cell counts as no value. */
export interface Share {
  readonly column: string;
  readonly parts: readonly { readonly value: string | null; readonly count: number }[];
}

/** How each chip column shares out the rows, and what every row holds alike. */
export function spreadOf(d: Pick<CallRows, 'columns' | 'rows'>, kinds: readonly ColumnKind[]): { readonly shares: readonly Share[]; readonly every: readonly { readonly column: string; readonly value: string }[] } {
  const shares = d.columns.flatMap((column, i) => {
    if (kinds[i] !== 'chip') return [];
    const n = new Map<string | null, number>();
    for (const r of d.rows) {
      const v = filled(r[i]) ? String(r[i]) : null;
      n.set(v, (n.get(v) ?? 0) + 1);
    }
    return [{ column, parts: [...n.entries()].sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count })) }];
  });
  const every = d.columns.flatMap((column, i) => {
    const value = kinds[i] === 'one' ? d.rows.map((r) => r[i]).find(filled) : undefined;
    return value === undefined ? [] : [{ column, value: String(value) }];
  });
  return { shares, every };
}

/** How the drawer orders and groups the rows: one column each, as a person picked from its header. */
export interface RowsView {
  readonly sort?: { readonly column: number; readonly desc: boolean };
  readonly group?: number;
}

/** One line of the drawer's grid: a group's heading with its count, or a row by where it stands among the answer's rows. */
export type RowsLine = { readonly kind: 'group'; readonly key: string; readonly value: string; readonly count: number } | { readonly kind: 'row'; readonly key: string; readonly at: number };

/** Orders two cells: numbers as numbers, words as words, an empty cell last. */
function compare(a: ToolCell | undefined, b: ToolCell | undefined, numeric: boolean): number {
  if (!filled(a) || !filled(b)) return Number(!filled(a)) - Number(!filled(b));
  return numeric ? Number(a) - Number(b) : String(a).localeCompare(String(b), 'en-US', { numeric: true });
}

/** The rows' order as the view says, then their groups: each group's heading before its rows, the largest group first, a folded one's rows left out. */
export function rowsLines(d: Pick<CallRows, 'rows'>, kinds: readonly ColumnKind[], view: RowsView, folded: ReadonlySet<string>): RowsLine[] {
  const order = d.rows.map((_, at) => at);
  const s = view.sort;
  if (s) order.sort((x, y) => (s.desc ? -1 : 1) * compare(d.rows[x]![s.column], d.rows[y]![s.column], atEnd(kinds[s.column] ?? 'text')) || x - y);
  const rowLine = (at: number): RowsLine => ({ kind: 'row', key: `r${at}`, at });
  if (view.group === undefined) return order.map(rowLine);
  const g = view.group;
  const groups = new Map<string, number[]>();
  for (const at of order) {
    const key = cellWords(d.rows[at]![g]);
    groups.set(key, [...(groups.get(key) ?? []), at]);
  }
  return [...groups.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .flatMap(([value, ats]) => [{ kind: 'group' as const, key: `g${value}`, value, count: ats.length }, ...(folded.has(`g${value}`) ? [] : ats.map(rowLine))]);
}

/** The rows as CSV, for a person to paste elsewhere: every cell quoted where it must be. */
export function rowsCsv(d: Pick<CallRows, 'columns' | 'rows'>): string {
  const q = (s: string): string => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [d.columns.map(q).join(','), ...d.rows.map((r) => d.columns.map((_, i) => q(cellWords(r[i]))).join(','))].join('\n');
}

/** How wide a text is drawn in one of a grid's faces: a column's name, a cell's words, a code, a chip. */
export type Measure = (text: string, face: 'head' | 'body' | 'code' | 'chip') => number;

/**
 * How wide each column is drawn, as a table sizes its own: room for its name with `head` around it,
 * and for its longest value among the first rows with a cell's padding, up to a width past which a
 * long value ends in an ellipsis.
 */
export function columnWidths(d: Pick<CallRows, 'columns' | 'rows'>, kinds: readonly ColumnKind[], measure: Measure, head: number): number[] {
  const sample = d.rows.slice(0, 400);
  return d.columns.map((name, i) => {
    const kind = kinds[i] ?? 'text';
    const face = kind === 'code' ? 'code' : kind === 'chip' ? 'chip' : 'body';
    // A chip's pill: its padding on both sides.
    const pill = kind === 'chip' ? 18 : 0;
    const longest = sample.reduce((most, r) => Math.max(most, measure(cellWords(r[i]), face)), measure('empty', 'body'));
    return Math.min(360, Math.ceil(Math.max(measure(name, 'head') + head, longest + pill + 24, 56)));
  });
}
