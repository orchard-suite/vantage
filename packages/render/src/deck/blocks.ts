/**
 * A slide's blocks (VAN-3035): `stats`, `chart`, and `table` fenced blocks
 * in the grammar of an Orrery report layout, the same names and fields, so
 * one guide line teaches both. A block holds its rows itself, which keeps it
 * static, or names a data set of its deck with `data:`, which the hub reads
 * from a source. What a block shows is worked out here from its rows, and a
 * bound block says on the slide where its rows came from and when.
 */
import { parse as parseYaml } from 'yaml';
import { chartNumber as said, type SlideChart, type SlideSource, type SlideStat, type SlideTable } from '@vantage/layout';

/** A data set's rows as a block reads them: its columns, and a value a column in each row. */
export interface DeckRows {
  readonly columns: readonly DeckColumn[];
  readonly rows: readonly (readonly unknown[])[];
  /** When the rows were read, as an ISO time. */
  readonly read?: string;
  /** Why the source did not answer the last time it was asked; the rows are the last it gave. */
  readonly stale?: string;
  /** Why there are no rows at all. */
  readonly error?: string;
  /** What the rows are, as a slide names them: the source and what was read of it. */
  readonly from?: string;
}

export interface DeckColumn {
  readonly id: string;
  readonly title?: string;
  readonly unit?: string;
  readonly decimals?: number;
}

/** The data sets a deck's blocks may read, by name, and their rows where they could be read. */
export interface DeckSets {
  readonly names: ReadonlySet<string>;
  rows(set: string): DeckRows | undefined;
}

export type BlockKind = 'stats' | 'chart' | 'table';
export const BLOCKS: readonly BlockKind[] = ['stats', 'chart', 'table'];

/** What a slide shows of its blocks, and where any bound block's rows came from. */
export interface FilledBlocks {
  stats: SlideStat[];
  chart?: SlideChart;
  table?: SlideTable;
  sources: SlideSource[];
}

const OF = ['count', 'sum', 'avg', 'min', 'max', 'first', 'last'] as const;
type Of = (typeof OF)[number];

const KEYS: Record<BlockKind, readonly string[]> = {
  stats: ['data', 'items', 'title'],
  chart: ['data', 'rows', 'type', 'title', 'x', 'y', 'unit', 'decimals'],
  table: ['data', 'rows', 'columns', 'limit', 'title'],
};
const ITEM_KEYS = ['name', 'title', 'label', 'value', 'of', 'column', 'unit', 'decimals', 'better', 'good', 'bad'];

/** Reads one block into what its slide shows; a problem says what is wrong with the block's text. */
export function fillBlock(kind: BlockKind, src: string, sets: DeckSets | undefined, out: FilledBlocks, problem: (message: string) => void): void {
  let doc: unknown;
  try {
    doc = parseYaml(src);
  } catch (e) {
    problem(`the ${kind} block is not YAML: ${(e as Error).message.split('\n')[0]}`);
    return;
  }
  // A stats block may be a bare list of numbers, the shortest static block.
  const map: Record<string, unknown> = Array.isArray(doc) && kind === 'stats' ? { items: doc } : doc && typeof doc === 'object' && !Array.isArray(doc) ? (doc as Record<string, unknown>) : {};
  if (!Object.keys(map).length) {
    problem(kind === 'stats' ? 'a stats block is a list of items, each with value and label, or data: naming a data set' : `a ${kind} block is a map with data: or rows:`);
    return;
  }
  const unknown = Object.keys(map).filter((k) => !KEYS[kind].includes(k));
  if (unknown.length) problem(`a ${kind} block has no ${unknown.join(', ')}; it takes ${KEYS[kind].join(', ')}`);
  const rows = rowsOf(kind, map, sets, out, problem);
  if (kind === 'stats') statsOf(map, rows, out, problem);
  else if (kind === 'chart') chartOf(map, rows, out, problem);
  else tableOf(map, rows, out, problem);
}

/** The rows a block reads: its own, or its data set's, with the set's source said on the slide. */
function rowsOf(kind: BlockKind, map: Record<string, unknown>, sets: DeckSets | undefined, out: FilledBlocks, problem: (m: string) => void): DeckRows | undefined {
  if (map.data !== undefined && map.rows !== undefined) problem(`a ${kind} block reads data: or holds rows:, not both`);
  if (map.rows !== undefined) {
    if (!Array.isArray(map.rows) || map.rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) {
      problem(`rows: of a ${kind} block is a list of maps, one a row`);
      return undefined;
    }
    return objectRows(map.rows as Record<string, unknown>[]);
  }
  if (map.data === undefined) return undefined;
  const name = typeof map.data === 'string' ? map.data : undefined;
  if (name === undefined) {
    problem(`data: of a ${kind} block names one data set of the deck`);
    return undefined;
  }
  if (sets && !sets.names.has(name)) {
    problem(`the deck has no data set ${name}; name it under the view's data: (guide#deck-slides)`);
    return undefined;
  }
  const rows = sets?.rows(name);
  if (!rows || rows.error !== undefined) {
    addSource(out, { said: `No rows from ${rows?.from ?? name} yet${rows?.error ? `: ${rows.error}` : ''}`, stale: true });
    return undefined;
  }
  const when = rows.read ? `, as of ${clock(rows.read)}` : '';
  addSource(out, rows.stale !== undefined ? { said: `${rows.from ?? name}${when}; the source did not answer the last read`, stale: true } : { said: `From ${rows.from ?? name}${when}`, stale: false });
  return rows;
}

function addSource(out: FilledBlocks, s: SlideSource): void {
  if (!out.sources.some((x) => x.said === s.said)) out.sources.push(s);
}

/** A time as a slide says it, in UTC: a deck's reader may be anywhere. */
function clock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** Rows given as maps: the columns in the order their keys first appear. */
export function objectRows(list: readonly Record<string, unknown>[]): DeckRows {
  const ids: string[] = [];
  for (const r of list) for (const k of Object.keys(r)) if (!ids.includes(k)) ids.push(k);
  return { columns: ids.map((id) => ({ id })), rows: list.map((r) => ids.map((id) => r[id])) };
}

/** A column by its id or its title, as an Orrery layout names one. */
function columnIndex(rows: DeckRows, name: string): number {
  const i = rows.columns.findIndex((c) => c.id === name);
  return i >= 0 ? i : rows.columns.findIndex((c) => c.title?.toLowerCase() === name.toLowerCase());
}

function num(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return undefined;
}

function text(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.map(text).join(', ');
  return JSON.stringify(v);
}

function scalar(v: unknown): string | undefined {
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined;
}

function statsOf(map: Record<string, unknown>, rows: DeckRows | undefined, out: FilledBlocks, problem: (m: string) => void): void {
  const items = map.items === undefined ? [] : Array.isArray(map.items) ? map.items : undefined;
  if (!items) {
    problem('items: of a stats block is a list');
    return;
  }
  // With no items, a bound block says how many rows its data set holds.
  if (!items.length) {
    if (map.data === undefined) problem('a stats block names data: or lists items');
    else out.stats.push({ value: rows ? said(rows.rows.length, 0, undefined) : 'n/a', label: scalar(map.title) ?? 'Rows' });
    return;
  }
  items.forEach((it, k) => {
    const e = it && typeof it === 'object' && !Array.isArray(it) ? (it as Record<string, unknown>) : {};
    const extra = Object.keys(e).filter((key) => !ITEM_KEYS.includes(key));
    if (extra.length) problem(`stats item ${k + 1} has no ${extra.join(', ')}; an item takes ${ITEM_KEYS.join(', ')}`);
    const label = scalar(e.title) ?? scalar(e.label) ?? scalar(e.name) ?? '';
    const unit = scalar(e.unit);
    const decimals = typeof e.decimals === 'number' ? e.decimals : undefined;
    if (e.value !== undefined) {
      const v = scalar(e.value);
      if (v === undefined) problem(`stats item ${k + 1} has a value that is not a number or words`);
      else out.stats.push({ value: `${v}${unit ?? ''}`, label });
      return;
    }
    if (map.data === undefined) {
      problem(`stats item ${k + 1} has no value; give it one, or name the block's data:`);
      return;
    }
    const of = (scalar(e.of) ?? 'count') as Of;
    if (!OF.includes(of)) {
      problem(`stats item ${k + 1} has of: ${String(e.of)}; use ${OF.join(', ')}`);
      return;
    }
    if (of !== 'count' && scalar(e.column) === undefined) {
      problem(`stats item ${k + 1} takes the ${of} of a column; name it with column:`);
      return;
    }
    const v = rows ? statOf(rows, of, scalar(e.column)) : undefined;
    const col = rows && scalar(e.column) !== undefined ? rows.columns[columnIndex(rows, scalar(e.column)!)] : undefined;
    out.stats.push({ value: v === undefined ? 'n/a' : said(v, decimals ?? col?.decimals, unit ?? col?.unit), label });
  });
}

/** One number over a column, as an Orrery stat works it out. */
function statOf(rows: DeckRows, of: Of, column: string | undefined): number | undefined {
  if (of === 'count') return rows.rows.length;
  const i = columnIndex(rows, column!);
  if (i < 0) return undefined;
  const values = rows.rows.map((r) => num(r[i])).filter((v): v is number => v !== undefined);
  if (!values.length) return undefined;
  switch (of) {
    case 'sum':
      return values.reduce((a, b) => a + b, 0);
    case 'avg':
      return values.reduce((a, b) => a + b, 0) / values.length;
    case 'min':
      return Math.min(...values);
    case 'max':
      return Math.max(...values);
    case 'first':
      return values[0];
    case 'last':
      return values[values.length - 1];
  }
}

function chartOf(map: Record<string, unknown>, rows: DeckRows | undefined, out: FilledBlocks, problem: (m: string) => void): void {
  const type = scalar(map.type) ?? 'bars';
  if (type === 'delta') {
    problem('a delta chart compares a report with its edition before, and a deck has no editions; use bars');
    return;
  }
  if (type !== 'bars' && type !== 'trend') {
    problem(`a chart is bars or trend, not ${type}`);
    return;
  }
  const title = scalar(map.title);
  const unit = scalar(map.unit);
  const decimals = typeof map.decimals === 'number' ? map.decimals : undefined;
  const chart: SlideChart = { type, labels: [], series: [], ...(title ? { title } : {}) };
  out.chart = chart;
  if (!rows) {
    if (map.data === undefined && map.rows === undefined) problem('a chart block reads data: or holds rows:');
    return;
  }
  const x = scalar(map.x) ?? rows.columns[0]?.id;
  const xi = x !== undefined ? columnIndex(rows, x) : -1;
  if (xi < 0) {
    problem(`the chart's x: ${x ?? '(none)'} is no column; its columns are ${rows.columns.map((c) => c.id).join(', ')}`);
    return;
  }
  const named = map.y === undefined ? undefined : Array.isArray(map.y) ? map.y.map(String) : [String(map.y)];
  // Left out, y is the first column of numbers after x.
  const ys = named ?? rows.columns.filter((_c, i) => i !== xi && rows.rows.some((r) => num(r[i]) !== undefined)).slice(0, 1).map((c) => c.id);
  const yi = ys.map((y) => ({ y, i: columnIndex(rows, y) }));
  const missing = yi.filter((c) => c.i < 0).map((c) => c.y);
  if (missing.length || !yi.length) {
    problem(`the chart's y: ${missing.join(', ') || '(none)'} is no column of numbers; its columns are ${rows.columns.map((c) => c.id).join(', ')}`);
    return;
  }
  const first = rows.columns[yi[0]!.i]!;
  out.chart = {
    ...chart,
    labels: rows.rows.map((r) => text(r[xi])),
    series: yi.map(({ i }) => ({ name: rows.columns[i]!.title ?? rows.columns[i]!.id, values: rows.rows.map((r) => num(r[i]) ?? null) })),
    ...((unit ?? first.unit) !== undefined ? { unit: (unit ?? first.unit)! } : {}),
    ...((decimals ?? first.decimals) !== undefined ? { decimals: (decimals ?? first.decimals)! } : {}),
  };
}

/** The most rows a table block reads, as an Orrery table's limit. */
const TABLE_LIMIT = 200;

function tableOf(map: Record<string, unknown>, rows: DeckRows | undefined, out: FilledBlocks, problem: (m: string) => void): void {
  if (!rows) {
    if (map.data === undefined && map.rows === undefined) problem('a table block reads data: or holds rows:');
    out.table = { header: [], rows: [] };
    return;
  }
  const wanted = map.columns === undefined ? rows.columns.map((c) => c.id) : Array.isArray(map.columns) ? map.columns.map(String) : undefined;
  if (!wanted) {
    problem('columns: of a table block is a list');
    return;
  }
  const idx = wanted.map((c) => ({ c, i: columnIndex(rows, c) }));
  const missing = idx.filter((x) => x.i < 0).map((x) => x.c);
  if (missing.length) problem(`the table has no column ${missing.join(', ')}; its columns are ${rows.columns.map((c) => c.id).join(', ')}`);
  const kept = idx.filter((x) => x.i >= 0);
  const limit = typeof map.limit === 'number' ? Math.max(1, Math.min(TABLE_LIMIT, Math.floor(map.limit))) : TABLE_LIMIT;
  const cell = (v: unknown, i: number): string => {
    const n = typeof v === 'number' ? v : undefined;
    const col = rows.columns[i]!;
    return n !== undefined ? said(n, col.decimals, col.unit) : text(v);
  };
  out.table = {
    header: kept.map(({ i }) => rows.columns[i]!.title ?? rows.columns[i]!.id),
    rows: rows.rows.slice(0, limit).map((r) => kept.map(({ i }) => cell(r[i], i))),
  };
}
