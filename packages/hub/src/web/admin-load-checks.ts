/**
 * The Health room's checks as the app draws them (VAN-3107): the verdict,
 * a box for every check by family, Needs a look (each check not fine as
 * one row: its number, what it is held to, its trend, and what is seen),
 * and each family's table, a row a check, that opens to every number of
 * it and what can be done. The judging is the hub's (load/checks.ts);
 * this only says it.
 */
import { FAMILIES, STATE_ORDER, judge, rangeSaid, tally, worstFirst, type Check, type CheckState, type FamilyId, type Measure } from '../load/checks.ts';
import { count, said } from '../load/signals.ts';
import type { LoadView } from '../load/view.ts';
import { splitWords, type LoadBlock } from './admin-load-lists.ts';
import type { HealthModel, Tone } from './health.ts';

export const toneOf = (s: CheckState): Tone => (s === 'over' ? 'bad' : s === 'off' ? 'warn' : 'ok');
/** The family the hub's own parts stand in, first in the room. */
export const PARTS_ID = 'parts';
/** How many rows of a family show before the rest fold. */
const ROWS_SHOWN = 6;
const OTHER_PARTS = ['files', 'render', 'search', 'outbound'] as const;
/** What a family's count column says: how often a route was called is not how many rows a table holds. */
const COUNT_HEAD: Record<FamilyId, string> = { routes: 'Calls', tools: 'Calls', refusals: 'Refused', callers: 'Calls', jobs: 'Ran', loops: 'Passes', listeners: 'Passes', outbound: 'Calls', files: 'Calls', writes: 'Events', processes: 'Samples', connections: 'Statements', database: 'Rows', data: 'Items', cleanup: 'How many', budgets: '' };

export interface CheckRow {
  readonly tone: Tone;
  readonly name: string;
  readonly sub?: string;
  /** Its leading number now, and which number that is when it is not the family's own. */
  readonly now: string;
  readonly nowOf?: string;
  readonly held: string;
  readonly normal: string;
  /** One point a day, then now. */
  readonly spark: readonly number[];
  readonly change: string;
  readonly calls: string;
  readonly extra: string;
  readonly extraTone?: Tone;
  /** Its time by part, in percent: the database, the hub's own code, and the rest. */
  readonly split?: readonly [number, number, number];
  /** What the row opens to: each number of it, where its time goes, and what can be done when it is not fine. */
  readonly open: {
    readonly measures: readonly { readonly tone: Tone; readonly label: string; readonly now: string; readonly held: string; readonly normal: string }[];
    readonly split?: string;
    readonly seen?: string;
    readonly why?: string;
    readonly fixes?: readonly string[];
  };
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
  /** One box a check, each with what it is on hover. */
  readonly boxes?: readonly { readonly tone: Tone; readonly title: string }[];
  /** The hub's parts, each named. */
  readonly chips?: readonly { readonly tone: Tone; readonly label: string; readonly href: string }[];
}

/** One family's checks, in a fold: its rows, the rest folded, and every number behind them. The slowest calls are a fold too, a list with no check. */
export interface LoadFold {
  readonly id: string;
  readonly title: string;
  readonly about: string;
  readonly n: string;
  /** How its checks stand; none for a list that holds no check. */
  readonly tone?: Tone;
  /** `all normal`, or what is off. */
  readonly says: string;
  readonly open: boolean;
  readonly table?: { readonly head: { readonly name: string; readonly now: string; readonly calls: string; readonly extra: string }; readonly rows: readonly CheckRow[]; readonly more: readonly CheckRow[]; readonly moreSays: string; readonly none: string };
  readonly blocks: readonly LoadBlock[];
}

export interface ChecksModel {
  readonly verdict: { readonly ok: number; readonly total: number; readonly over: number; readonly off: number };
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

const saysOf = (n: Record<CheckState, number>, short = false): string => [n.over ? `${n.over} over budget` : '', n.off ? `${n.off} outside ${short ? 'normal' : 'their normal'}` : ''].filter(Boolean).join(', ') || 'all normal';

function rowOf(c: Check, f: (typeof FAMILIES)[number], v: LoadView): CheckRow {
  const m = c.measures.find((x) => x.label === f.primary) ?? c.measures[0];
  const x = f.extra ? c.measures.find((y) => y.label === f.extra && y !== m) : undefined;
  const s = c.work ? v.split.find((y) => y.work === c.work) : undefined;
  const other = s ? OTHER_PARTS.reduce((t, p) => t + (s.parts[p] ?? 0), 0) : 0;
  const all = s ? s.parts.db + s.parts.own + other : 0;
  const pct = (n: number): number => Number(((n / all) * 100).toFixed(1));
  return {
    tone: toneOf(c.state),
    name: c.label ?? c.name,
    ...(c.label ? { sub: c.name } : {}),
    now: m ? said(m.value, m.unit) : '',
    ...(f.id === 'budgets' && m?.budget && judge(m.value, m.unit, m.budget.at, undefined) === 'over' ? { nowOf: 'past it' } : m && m.label !== f.primary ? { nowOf: m.label } : {}),
    held: m?.budget ? said(m.budget.at, m.unit) : '',
    normal: m ? range(m) : '',
    spark: m ? sparkOf(m) : [],
    change: m ? changeSaid(m) : '',
    calls: c.calls ? count(c.calls) : '',
    extra: x ? `${said(x.value, x.unit)}${x.budget ? ` of ${said(x.budget.at, x.unit)}` : ''}` : '',
    ...(x && x.state !== 'ok' ? { extraTone: toneOf(x.state) } : {}),
    ...(s && all > 0 ? { split: [pct(s.parts.db), pct(s.parts.own), pct(other)] as const } : {}),
    open: {
      measures: c.measures.map((y) => ({ tone: toneOf(y.state), label: y.label, now: said(y.value, y.unit), held: y.budget ? said(y.budget.at, y.unit) : '', normal: range(y) })),
      ...(s?.count ? { split: splitWords(s) } : {}),
      ...(c.advice ? { seen: c.advice.seen, why: c.advice.why, fixes: c.advice.fixes } : {}),
    },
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
  const n = { ok: h.parts.filter((p) => p.tone === 'ok').length, off: h.parts.filter((p) => p.tone === 'warn').length, over: h.parts.filter((p) => p.tone === 'bad').length };
  return {
    group: { id: PARTS_ID, title: "The hub's parts", n: h.parts.length, over: n.over, off: n.off, chips: h.parts.map((p) => ({ tone: p.tone, label: p.title, href: `#${p.id}` })) },
    looks: h.parts.filter((p) => p.tone !== 'ok').map((p) => ({ tone: p.tone === 'bad' ? 'bad' : 'warn', name: p.title, family: "The hub's parts", number: '', against: '', spark: [], change: '', seen: p.says, href: `#${p.id}` })),
    fold: { id: PARTS_ID, title: "The hub's parts", about: 'The workers and their lanes, the jobs that failed, the search index against the database, and the stores.', n: `${h.parts.length} checks`, tone: n.over ? 'bad' : n.off ? 'warn' : 'ok', says: saysOf(n, true), open: false, blocks: [] },
  };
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
    sea.push({ id: f.id, title: f.title, n: list.length, over: n.over, off: n.off, boxes: list.map((c) => ({ tone: toneOf(c.state), title: `${c.label ?? c.name}${c.measures[c.lead] ? `: ${c.measures[c.lead]!.label.toLowerCase()} ${said(c.measures[c.lead]!.value, c.measures[c.lead]!.unit)}` : ''}` })) });
    const ranked = [...list].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || b.ms - a.ms || b.calls - a.calls);
    const shown = Math.max(ROWS_SHOWN, n.over + n.off);
    const rest = ranked.slice(shown);
    folds.push({
      id: f.id,
      title: f.title,
      about: f.about,
      n: `${list.length} ${list.length === 1 ? 'check' : 'checks'}`,
      tone: n.over ? 'bad' : n.off ? 'warn' : 'ok',
      says: `${saysOf(n, true)}${f.id === 'budgets' ? ', set them here' : ''}`,
      open: f.id === 'routes',
      table: {
        head: { name: f.one, now: `${f.primary} now`, calls: COUNT_HEAD[f.id], extra: f.extra },
        rows: ranked.slice(0, shown).map((c) => rowOf(c, f, v)),
        more: rest.map((c) => rowOf(c, f, v)),
        moreSays: `${rest.length} more ${f.many}, all normal`,
        none: f.id === 'budgets' ? 'No budget is set.' : 'Nothing counted in this window.',
      },
      blocks: blocks[f.id] ?? [],
    });
  }
  const one = new Map<FamilyId, string>(FAMILIES.map((f) => [f.id, f.one]));
  return {
    verdict: { ok: all.ok + parts.group.n - parts.group.over - parts.group.off, total: v.checks.length + parts.group.n, over: all.over + parts.group.over, off: all.off + parts.group.off },
    sea,
    looks: [...parts.looks.filter((l) => l.tone === 'bad'), ...worstFirst(v.checks.filter((c) => c.state !== 'ok')).map((c) => lookOf(c, one.get(c.family) ?? '')), ...parts.looks.filter((l) => l.tone === 'warn')].sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'bad' ? -1 : 1)),
    // The fold that opens first leads; the rest follow as the boxes order them, and the list with no check ends them.
    folds: [...folds.filter((f) => f.open), parts.fold, ...folds.filter((f) => !f.open), { id: 'slow', title: 'Slowest calls', about: 'The slowest single calls of the window, each with where its time went.', n: v.slow.length ? `the ${v.slow.length} slowest` : 'none in this window', says: 'a list', open: false, blocks: blocks.slow ?? [] }],
  };
}
