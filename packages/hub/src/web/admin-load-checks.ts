/**
 * The Health room's checks as the app draws them (VAN-3107): the verdict,
 * a box for every check by family, Needs a look (each check not fine as
 * one row: its number, what it is held to, its trend, and what is seen),
 * and each family's table, a row a check, each number on a bar in its own
 * color, that opens to every number of it and what can be done. The judging is the hub's (load/checks.ts);
 * this only says it.
 */
import { FAMILIES, KINDS, STATE_ORDER, edgeOf, isPast, isWrong, rangeSaid, tally, worstFirst, type Check, type CheckState, type FamilyId, type KindId, type Measure, type Needs, type Shape } from '../load/checks.ts';
import { count, said } from '../load/signals.ts';
import type { LoadView } from '../load/view.ts';
import { splitWords, type LoadBlock } from './admin-load-lists.ts';
import type { HealthModel, Tone } from './health.ts';

/** A check's color: the room's own three, and a neutral one for what is not judged. */
export type CheckTone = Tone | 'few';
export const toneOf = (s: CheckState): CheckTone => (s === 'over' ? 'bad' : s === 'off' ? 'warn' : s);
/** The family the hub's own parts stand in, first in the room. */
export const PARTS_ID = 'parts';
/** How many rows of a family show before the rest fold. */
const ROWS_SHOWN = 6;
const OTHER_PARTS = ['files', 'render', 'search', 'outbound'] as const;
/** What a family's count column says: how often a route was called is not how many rows a table holds. */
const COUNT_HEAD: Record<FamilyId, string> = { routes: 'Calls', tools: 'Calls', refusals: 'Refused', callers: 'Calls', jobs: 'Ran', loops: 'Passes', listeners: 'Passes', outbound: 'Calls', files: 'Calls', writes: 'Events', processes: 'Samples', connections: 'Statements', database: 'Rows', data: 'Items', cleanup: 'How many', budgets: '' };

/** One number of a check on its bar: what it is held to sits at the middle of every bar, so bars compare down a column. */
export interface Meter {
  readonly tone: CheckTone;
  readonly label: string;
  readonly now: string;
  /** Its budget, or where it leaves its normal when it has none; empty when it is held to nothing. */
  readonly held: string;
  readonly normal: string;
  /** How it stands, in words. */
  readonly says: string;
  /** How many times its budget it is, from twice. */
  readonly times?: string;
  /** Its bar, in percent of the width; none when it is held to nothing. */
  readonly bar?: { readonly fill: number; readonly cut: boolean; readonly budget: boolean; readonly normal?: readonly [left: number, width: number] };
  /** What is said under it: what is wrong and what can be done, or why it is not judged. */
  readonly note?: { readonly seen: string; readonly why?: string; readonly fixes?: readonly string[] };
}

export interface CheckRow {
  readonly tone: CheckTone;
  readonly name: string;
  readonly sub?: string;
  /** Why it is not green, a line for each way, or that it is too small to matter. */
  readonly says: readonly { readonly tone: CheckTone; readonly text: string }[];
  /** Its numbers under the table's columns, each the column's own, null where it has none. */
  readonly cells: readonly (Meter | null)[];
  /** The first column's number, one point a day, then now, in that number's own tone. */
  readonly spark: readonly number[];
  readonly sparkTone: CheckTone;
  readonly change: string;
  readonly calls: string;
  /** Its time by part, in percent: the database, the hub's own code, and the rest. */
  readonly split?: readonly [number, number, number];
  /** What the row opens to: each number of it on its bar, and where its time goes. */
  readonly open: { readonly measures: readonly Meter[]; readonly split?: string };
}

export interface LookRow {
  readonly tone: 'warn' | 'bad';
  readonly name: string;
  readonly family: string;
  readonly number: string;
  readonly against: string;
  readonly spark: readonly number[];
  readonly change: string;
  readonly seen: string;
  readonly why?: string;
  readonly fixes?: readonly string[];
  /** The fold that holds its row. */
  readonly href: string;
}

export interface SeaGroup {
  readonly id: string;
  readonly title: string;
  readonly n: number;
  readonly over: number;
  readonly off: number;
  readonly few: number;
  /** One box a check, each with what it is on hover. */
  readonly boxes?: readonly { readonly tone: CheckTone; readonly title: string }[];
  /** The hub's parts, each named. */
  readonly chips?: readonly { readonly tone: Tone; readonly label: string; readonly href: string }[];
}

/** One family's checks, in a fold: its rows, the rest folded, and every number behind them. The slowest calls are a fold too, a list with no check. */
export interface CheckTable {
  readonly head: { readonly name: string; readonly columns: readonly string[]; readonly trend: string; readonly calls: string };
  readonly rows: readonly CheckRow[];
  readonly more: readonly CheckRow[];
  readonly moreTone: CheckTone;
  readonly moreSays: string;
}

export interface LoadFold {
  readonly id: string;
  readonly title: string;
  readonly about: string;
  readonly n: string;
  /** How its checks stand; none for a list that holds no check. */
  readonly tone?: CheckTone;
  /** `all normal`, or what is off. */
  readonly says: string;
  readonly open: boolean;
  /** Its checks, a table for each kind it holds, all of as many columns. */
  readonly tables?: readonly CheckTable[];
  /** What it says when it holds no check. */
  readonly none?: string;
  readonly blocks: readonly LoadBlock[];
}

export interface ChecksModel {
  readonly verdict: { readonly ok: number; readonly total: number; readonly over: number; readonly off: number; readonly few: number };
  readonly sea: readonly SeaGroup[];
  readonly looks: readonly LookRow[];
  readonly folds: readonly LoadFold[];
}

const some = (n: number | null): n is number => n !== null;
const range = (m: Measure): string => (m.normal ? rangeSaid(m.normal, m.unit, said) : '');
const sparkOf = (m: Measure): number[] => [...m.days.filter(some), m.value].map((n) => Number(n.toPrecision(4)));

/** How far a number moved from the oldest day of its week: points for a share, percent for the rest. */
function changeSaid(m: Measure): string {
  if (!m.days.length) return '';
  const first = m.days.find(some);
  if (first === undefined) return 'new';
  const signed = (d: number): string => `${d > 0 ? '+' : ''}${d}`;
  if (m.unit === 'percent') {
    const d = Math.round((m.value - first) * 100);
    return `${signed(d)} ${Math.abs(d) === 1 ? 'point' : 'points'}`;
  }
  if (!first) return m.value ? 'new' : '0%';
  const ratio = m.value / first;
  return ratio >= 10 ? `${Math.round(ratio)}x` : `${signed(Math.round((ratio - 1) * 100))}%`;
}

const saysOf = (n: Record<CheckState, number>): string => [n.over ? `${n.over} over budget` : '', n.off ? `${n.off} outside normal` : '', n.few ? `${n.few} not judged` : ''].filter(Boolean).join(', ') || 'all normal';

/** The numbers a table shows as columns: its leading one, how often it fails, and its second. */
const columnsOf = (f: Shape, list: readonly Check[]): string[] => {
  const has = (label: string): boolean => list.some((c) => c.measures.some((m) => m.label === label));
  return [f.primary, 'Failed', f.extra].filter((l, i, all) => l && all.indexOf(l) === i && (l === f.primary || has(l)));
};
/** A column of characters says so once, in its head. */
const headOf = (label: string, list: readonly Check[]): string => (list.some((c) => c.measures.some((m) => m.label === label && m.unit === 'chars')) ? `${label}, chars` : label);
const bare = (m: Meter): Meter => ({ ...m, now: m.now.replace(/ chars$/, ''), held: m.held.replace(/ chars$/, '') });

const nounOf = (n: Needs): string => n.noun[n.have === 1 ? 0 : 1];
/** Where a value stands on a bar, in percent, when what it is held to stands at the middle. */
const onBar = (value: number, line: number): number => Number(Math.min(100, Math.max(0, (value / line) * 50)).toFixed(1));

function meterOf(m: Measure): Meter {
  const budget = m.budget?.at;
  // What is too small to cost anything is held to nothing.
  const line = m.small ? 0 : (budget ?? (m.normal ? edgeOf(m.normal, m.unit) : 0));
  const ratio = line ? m.value / line : 0;
  const says = m.small
    ? `Under ${count(m.small.of)} ${m.small.noun[1]}`
    : m.few
      ? `${count(m.few.have)} of ${count(m.few.of)} ${m.few.noun[1]}`
      : m.state === 'few'
        ? 'Judged on its own check'
        : m.state === 'over'
          ? 'Over budget'
          : m.state === 'off'
            ? 'Outside its normal'
            : budget !== undefined
              ? 'Under budget'
              : m.normal
                ? 'Normal'
                : '';
  const past = isPast(m.value, m.unit, budget);
  const note = m.advice
    ? { seen: m.advice.seen, why: m.advice.why, fixes: m.advice.fixes }
    : m.state === 'few' && past
      ? { seen: m.few ? `It is past its budget, but ${count(m.few.have)} ${nounOf(m.few)} ${m.few.have === 1 ? 'is' : 'are'} too few to judge it by. It is judged from ${count(m.few.of)} ${m.few.noun[1]}.` : 'It is past this budget. The check of what it is set on says so, and what can be done.' }
      : undefined;
  return {
    tone: toneOf(m.state),
    label: m.label,
    now: said(m.value, m.unit),
    held: line ? said(line, m.unit) : '',
    normal: range(m) || (m.days.length ? 'none yet' : ''),
    says,
    ...(budget && ratio >= 2 ? { times: `${ratio < 100 ? Number(ratio.toFixed(1)) : count(ratio)}x` } : {}),
    ...(line > 0
      ? { bar: { fill: onBar(m.value, line), cut: ratio > 2, budget: budget !== undefined, ...(m.normal ? { normal: [onBar(m.normal[0], line), Number((onBar(m.normal[1], line) - onBar(m.normal[0], line)).toFixed(1))] as const } : {}) } }
      : {}),
    ...(note ? { note } : {}),
  };
}

/** Why a check is not green, in a line for each way, or why it is green when its size is the reason; a number with no column of its own says what it is. */
function whyOf(c: Check, columns: readonly string[]): CheckRow['says'] {
  const line = (state: CheckState, words: string): CheckRow['says'] => {
    const list = c.measures.filter((m) => m.state === state).map((m) => (columns.includes(m.label) ? m.label : `${m.label} ${said(m.value, m.unit)}`));
    return list.length ? [{ tone: toneOf(state), text: `${words}: ${list.join(', ')}` }] : [];
  };
  const { few, small } = c.measures[c.lead] ?? {};
  if (c.state === 'few') return [{ tone: 'few', text: few ? `Not judged: ${count(few.have)} ${nounOf(few)}, needs ${count(few.of)}` : 'Past it: judged on its own check' }];
  if (c.state === 'ok' && small) return [{ tone: 'ok', text: `Too small to matter: ${count(small.have)} ${nounOf(small)}` }];
  return [...line('over', 'Over budget'), ...line('off', 'Outside its normal')];
}

function rowOf(c: Check, f: Shape, columns: readonly string[], v: LoadView): CheckRow {
  const first = c.measures.find((x) => x.label === f.primary);
  // Opened, its numbers stand in the order of the columns, then the rest.
  const place = (m: Measure): number => (m === first ? -1 : columns.includes(m.label) ? columns.indexOf(m.label) : columns.length);
  const s = c.work ? v.split.find((y) => y.work === c.work) : undefined;
  const other = s ? OTHER_PARTS.reduce((t, p) => t + (s.parts[p] ?? 0), 0) : 0;
  const all = s ? s.parts.db + s.parts.own + other : 0;
  const pct = (n: number): number => Number(((n / all) * 100).toFixed(1));
  return {
    tone: toneOf(c.state),
    name: c.label ?? c.name,
    ...(c.label ? { sub: c.name } : {}),
    says: whyOf(c, columns),
    cells: columns.map((l) => {
      const m = c.measures.find((x) => x.label === l);
      return m ? bare(meterOf(m)) : null;
    }),
    spark: first ? sparkOf(first) : [],
    sparkTone: toneOf(first?.state ?? 'ok'),
    change: first ? changeSaid(first) : '',
    calls: c.calls ? count(c.calls) : '',
    ...(s && all > 0 ? { split: [pct(s.parts.db), pct(s.parts.own), pct(other)] as const } : {}),
    open: { measures: [...c.measures].sort((a, b) => place(a) - place(b)).map(meterOf), ...(s?.count ? { split: splitWords(s) } : {}) },
  };
}

function lookOf(c: Check, one: string): LookRow {
  const m = c.measures[c.lead]!;
  const moved = changeSaid(m);
  return {
    tone: c.state === 'over' ? 'bad' : 'warn',
    name: c.label ?? c.name,
    family: one,
    number: said(m.value, m.unit),
    against: c.state === 'over' ? `${m.label}, budget ${said(m.budget?.at ?? 0, m.unit)}` : `${m.label}, its normal is ${range(m)}`,
    spark: sparkOf(m),
    change: moved === 'new' ? 'new this week' : moved ? `${moved} in 7 days` : '',
    seen: c.advice?.seen ?? '',
    ...(c.advice ? { why: c.advice.why, fixes: c.advice.fixes } : {}),
    href: `#${c.family}`,
  };
}

/** The hub's own parts as checks: each stands as its tone says. */
function partsOf(h: HealthModel): { group: SeaGroup; looks: LookRow[]; fold: LoadFold } {
  const n = { few: 0, ok: h.parts.filter((p) => p.tone === 'ok').length, off: h.parts.filter((p) => p.tone === 'warn').length, over: h.parts.filter((p) => p.tone === 'bad').length };
  return {
    group: { id: PARTS_ID, title: "The hub's parts", n: h.parts.length, over: n.over, off: n.off, few: 0, chips: h.parts.map((p) => ({ tone: p.tone, label: p.title, href: `#${p.id}` })) },
    looks: h.parts.filter((p) => p.tone !== 'ok').map((p) => ({ tone: p.tone === 'bad' ? 'bad' : 'warn', name: p.title, family: "The hub's parts", number: '', against: '', spark: [], change: '', seen: p.says, href: `#${p.id}` })),
    fold: { id: PARTS_ID, title: "The hub's parts", about: 'The workers and their lanes, the jobs that failed, the search index against the database, and the stores.', n: `${h.parts.length} checks`, tone: n.over ? 'bad' : n.off ? 'warn' : 'ok', says: saysOf(n), open: false, blocks: [] },
  };
}

/** One table of a family's checks: what is wrong shows, and what would be had it been judged; the rest fold past a few rows. */
function tableOf(list: readonly Check[], shape: Shape, about: { readonly many: string; readonly calls: string }, v: LoadView): CheckTable {
  const past = (c: Check): boolean => c.state === 'few' && c.measures.some((m) => isPast(m.value, m.unit, m.budget?.at));
  const ranked = [...list].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || Number(past(b)) - Number(past(a)) || b.ms - a.ms || b.calls - a.calls);
  const shown = Math.max(ROWS_SHOWN, ranked.filter((c) => isWrong(c.state) || past(c)).length);
  const left = tally(ranked.slice(shown));
  const columns = columnsOf(shape, list);
  const rows = ranked.map((c) => rowOf(c, shape, columns, v));
  return {
    head: { name: shape.head ?? shape.one, columns: columns.map((l) => headOf(l, list)), trend: rows.some((r) => r.change || r.spark.length > 1) ? `${shape.primary}, 7 days` : '', calls: about.calls },
    rows: rows.slice(0, shown),
    more: rows.slice(shown),
    moreTone: left.ok || !left.few ? 'ok' : 'few',
    moreSays: `${rows.length - shown} more ${about.many}, ${left.few ? (left.ok ? `${left.ok} normal, ${left.few} not judged` : 'not judged') : 'all normal'}`,
  };
}

/** A family's tables, the one with the worst check first, the family's own first of two alike. A narrow one is filled out with empty columns, so all of them line up. */
function tablesOf(f: (typeof FAMILIES)[number], list: readonly Check[], v: LoadView): CheckTable[] {
  const by = new Map<KindId | undefined, Check[]>();
  for (const c of list) by.set(c.kind, [...(by.get(c.kind) ?? []), c]);
  const worst = (checks: readonly Check[]): number => Math.min(...checks.map((c) => STATE_ORDER[c.state]));
  const tables = [...by].sort(([a, x], [b, y]) => worst(x) - worst(y) || Number(!!a) - Number(!!b)).map(([k, checks]) => tableOf(checks, k ? KINDS[k] : f, { many: k ? KINDS[k].many : f.many, calls: k ? '' : COUNT_HEAD[f.id] }, v));
  const wide = Math.max(...tables.map((t) => t.head.columns.length));
  const fill = <T,>(cells: readonly T[], with_: T): T[] => [...cells, ...Array<T>(wide - cells.length).fill(with_)];
  const wider = (r: CheckRow): CheckRow => ({ ...r, cells: fill<CheckRow['cells'][number]>(r.cells, null) });
  return tables.map((t) => ({ ...t, head: { ...t.head, columns: fill(t.head.columns, '') }, rows: t.rows.map(wider), more: t.more.map(wider) }));
}

export function checksModel(v: LoadView, h: HealthModel, blocks: Readonly<Record<string, readonly LoadBlock[]>>): ChecksModel {
  const parts = partsOf(h);
  const by = new Map<FamilyId, Check[]>(FAMILIES.map((f) => [f.id, []]));
  for (const c of v.checks) by.get(c.family)!.push(c);
  const all = tally(v.checks);
  const sea: SeaGroup[] = [parts.group];
  const folds: LoadFold[] = [];
  for (const f of FAMILIES) {
    const list = by.get(f.id)!;
    const n = tally(list);
    sea.push({ id: f.id, title: f.title, n: list.length, over: n.over, off: n.off, few: n.few, boxes: list.map((c) => ({ tone: toneOf(c.state), title: `${c.label ?? c.name}${c.measures[c.lead] ? `: ${c.measures[c.lead]!.label.toLowerCase()} ${said(c.measures[c.lead]!.value, c.measures[c.lead]!.unit)}` : ''}` })) });
    folds.push({
      id: f.id,
      title: f.title,
      about: f.about,
      n: `${list.length} ${list.length === 1 ? 'check' : 'checks'}`,
      tone: n.over ? 'bad' : n.off ? 'warn' : n.few && !n.ok ? 'few' : 'ok',
      says: `${saysOf(n)}${f.id === 'budgets' ? ', set them here' : ''}`,
      open: f.id === 'routes',
      tables: tablesOf(f, list, v),
      none: f.id === 'budgets' ? 'No budget is set.' : 'Nothing counted in this window.',
      blocks: blocks[f.id] ?? [],
    });
  }
  const one = new Map<FamilyId, string>(FAMILIES.map((f) => [f.id, f.one]));
  return {
    verdict: { ok: all.ok + parts.group.n - parts.group.over - parts.group.off, total: v.checks.length + parts.group.n, over: all.over + parts.group.over, off: all.off + parts.group.off, few: all.few },
    sea,
    looks: [...parts.looks.filter((l) => l.tone === 'bad'), ...worstFirst(v.checks.filter((c) => isWrong(c.state))).map((c) => lookOf(c, one.get(c.family) ?? '')), ...parts.looks.filter((l) => l.tone === 'warn')].sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'bad' ? -1 : 1)),
    // The fold that opens first leads; the rest follow as the boxes order them, and the list with no check ends them.
    folds: [...folds.filter((f) => f.open), parts.fold, ...folds.filter((f) => !f.open), { id: 'slow', title: 'Slowest calls', about: 'The slowest single calls of the window, each with where its time went.', n: v.slow.length ? `the ${v.slow.length} slowest` : 'none in this window', says: 'a list', open: false, blocks: blocks.slow ?? [] }],
  };
}
