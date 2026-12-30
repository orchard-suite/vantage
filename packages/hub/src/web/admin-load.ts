/**
 * The Health room at /admin/health (VAN-3107, VAN-5048), as a model the app
 * draws: whether everything the hub does is normal, and what is hurting.
 * The verdict and a box for every check, Needs a look, where the time goes
 * down to the statement, then every check by family, each with the
 * numbers behind it and the budgets that hold it. It reads the same view
 * and checks as the `load` text an agent reads.
 */
import { AREAS } from '../load/work.ts';
import { AREA_WORDS, noTime, WINDOWS, type AreaName, type LoadView, type Window } from '../load/view.ts';
import { count, said, took } from '../load/signals.ts';
import { BUDGET_ADVICE, BUDGET_KINDS, budgetState, EVERY, WARN_ONLY, type BudgetKind } from '../load/budgets.ts';
import { usedNow } from '../load/check-families.ts';
import { BY_WORDS, FLAME_BY, type Flame, type FlameBy } from '../load/flame.ts';
import { databaseWords } from '../load/db-own.ts';
import { everyList, whenSaid } from './admin-load-lists.ts';
import { checksModel, type ChecksModel } from './admin-load-checks.ts';
import type { HealthModel } from './health.ts';

const WINDOW_WORDS: Record<Window, string> = { 24: '24 hours', 168: '7 days', 720: '30 days' };
const HOUR_MS = 3_600_000;

/** One budget to read and change: its name, what is used of it now, and its numbers, null for none. */
export interface BudgetLine {
  readonly name: string;
  readonly label: string;
  readonly used: string;
  readonly state?: string;
  readonly warn: number | null;
  readonly limit: number | null;
}

/** Where the time goes: the hours of the window, the one picked, and its work down to the statement. */
export interface TimeModel {
  readonly by: readonly { readonly id: FlameBy; readonly label: string; readonly href: string; readonly pressed: boolean }[];
  readonly note: string;
  /** One bar an hour, or a day past a week: its height against the fullest, split by area. */
  readonly bars: readonly { readonly href: string; readonly title: string; readonly pct: number; readonly picked: boolean; readonly segs: readonly { readonly area: string; readonly flex: number }[] }[];
  readonly aria: string;
  readonly ends?: readonly [string, string];
  readonly flame: Flame;
}

export interface AdminLoadModel extends ChecksModel {
  readonly hours: number;
  readonly windows: readonly { readonly hours: number; readonly label: string }[];
  /** When the ledger last counted, in the estate's zone. */
  readonly at: string;
  readonly counted: string;
  readonly stats: readonly (readonly [string, string])[];
  readonly time: TimeModel;
  readonly budgets: {
    readonly count: number;
    readonly kinds: readonly { readonly kind: BudgetKind; readonly title: string; readonly what: string; readonly warnOnly: boolean; readonly placeholder: string; readonly names: readonly string[]; readonly rows: readonly BudgetLine[] }[];
  };
}

/** The Health room: the checks and the load, with the hub's own parts. */
export type HealthRoomModel = AdminLoadModel & { readonly health: HealthModel };

/** One bar of the window: an hour, or a day in the estate's zone past a week. */
export interface TimeBar {
  /** Its first hour. */
  readonly hour: string;
  /** How many hours it holds. */
  readonly span: number;
  readonly label: string;
  readonly areas: Record<AreaName, number>;
  readonly ms: number;
}

export function timeBars(v: LoadView, zone: string): TimeBar[] {
  const byDay = v.hours > 168;
  const groups = new Map<string, { hour: string; span: number; label: string; areas: Record<AreaName, number> }>();
  for (const h of v.hourly) {
    const key = byDay ? whenSaid(h.hour, zone, 'day') : h.hour;
    const g = groups.get(key) ?? { hour: h.hour, span: 0, label: byDay ? key : whenSaid(h.hour, zone, 'hour'), areas: noTime() };
    g.span++;
    for (const a of AREAS) g.areas[a] += h[a];
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({ ...g, ms: AREAS.reduce((s, a) => s + g.areas[a], 0) }));
}

/** The bar a page opens on: the one asked for, else the fullest of those with work counted down to the statement (`since`), else the fullest. */
export function pickBar(bars: readonly TimeBar[], hour: string | undefined, since: number): TimeBar {
  const asked = hour ? bars.find((b) => Date.parse(b.hour) === Math.floor(Date.parse(hour) / HOUR_MS) * HOUR_MS) : undefined;
  const fullest = (of: readonly TimeBar[]): TimeBar | undefined => of.reduce<TimeBar | undefined>((best, b) => (!best || b.ms > best.ms ? b : best), undefined);
  return asked ?? fullest(bars.filter((b) => Date.parse(b.hour) + b.span * HOUR_MS > since)) ?? fullest(bars) ?? { hour: new Date(Math.floor(Date.now() / HOUR_MS) * HOUR_MS).toISOString(), span: 1, label: '', areas: noTime(), ms: 0 };
}

function time(v: LoadView, zone: string, bars: readonly TimeBar[], flame: Flame): TimeModel {
  const top = Math.max(0, ...bars.map((b) => b.ms));
  const fullest = bars.find((b) => b.ms === top && top > 0);
  const picked = bars.find((b) => b.hour === flame.hour);
  const one = v.hours > 168 ? 'day' : 'hour';
  const link = (hour: string, by: FlameBy): string => `?hours=${v.hours}&hour=${encodeURIComponent(hour)}&by=${by}#time`;
  const whole = flame.by === 'hub' ? took(AREAS.reduce((s, a) => s + v.areas[a], 0)) : flame.by === 'db' ? took(v.split.reduce((s, x) => s + x.parts.db, 0)) : count(v.split.reduce((s, x) => s + x.statements, 0));
  return {
    by: FLAME_BY.map((id) => ({ id, label: BY_WORDS[id].title, href: link(flame.hour, id), pressed: flame.by === id })),
    note: `${picked?.label ?? ''}${picked && picked === fullest ? `, the fullest ${one}` : ''}: ${flame.total} ${flame.by === 'statements' ? '' : 'of '}${BY_WORDS[flame.by].of}. ${whole} in the ${WINDOW_WORDS[v.hours]}. ${databaseWords(v)}`,
    bars: bars.map((b) => ({
      href: link(b.hour, flame.by),
      title: `${b.label}: ${b.ms ? AREAS.filter((a) => b.areas[a] > 0).map((a) => `${AREA_WORDS[a].title} ${took(b.areas[a])}`).join(', ') : 'nothing'}`,
      pct: top ? Number(((b.ms / top) * 100).toFixed(1)) : 0,
      picked: b.hour === flame.hour,
      segs: AREAS.filter((a) => b.areas[a] > 0).map((a) => ({ area: a, flex: Number(((b.areas[a] / b.ms) * 100).toFixed(1)) })),
    })),
    aria: `Hub time by ${one}: ${AREAS.map((a) => `${AREA_WORDS[a].title} ${took(v.areas[a])}`).join(', ')}`,
    ...(bars.length ? { ends: [bars[0]!.label, 'now'] as const } : {}),
    flame,
  };
}

function stats(v: LoadView): AdminLoadModel['stats'] {
  const sum = AREAS.reduce((s, a) => s + v.areas[a], 0);
  return [
    [took(sum), 'of hub time'],
    [count(v.routes.reduce((s, r) => s + r.calls, 0)), 'calls'],
    [count(v.routes.reduce((s, r) => s + r.errors, 0)), 'failed'],
    [count(v.tools.reduce((s, r) => s + r.calls, 0)), 'agent tool calls'],
    [count(v.jobs.reduce((s, r) => s + r.calls, 0)), 'jobs run'],
    [count(v.jobs.reduce((s, r) => s + r.due, 0)), 'jobs waiting now'],
    ...(v.census ? [[said(v.census.database, 'bytes'), 'in the database'] as const] : []),
  ];
}

function budgetLine(v: LoadView, kind: BudgetKind, name: string, warn: number | null, limit: number | null): BudgetLine {
  const used = usedNow(v, kind, name);
  const state = used === null ? 'ok' : budgetState(used, { warn: warn ?? undefined, limit: limit ?? undefined });
  const where = kind === 'items' ? 'items in the space' : kind === 'p99' ? '99 in 100 within' : kind === 'statements' ? 'statements a call' : kind === 'share' ? 'of database time' : 'this hour';
  return {
    name,
    label: name === EVERY ? 'Every one' : name,
    used: `${where}: ${used === null ? 'not counted yet' : kind === 'p99' ? took(used) : kind === 'share' ? said(used / 100, 'percent') : count(used)}`,
    ...(state !== 'ok' ? { state: state === 'limit' ? 'at its limit' : 'past its warning' } : {}),
    warn,
    limit,
  };
}

/** Each budget that is set, whatever it is for, with where it stands now: one past its number first. */
export function budgetsNow(v: LoadView): readonly (BudgetLine & { readonly kind: string })[] {
  return BUDGET_KINDS.flatMap((kind) => Object.entries(v.budgets[kind]).map(([name, b]) => ({ ...budgetLine(v, kind, name, b.warn ?? null, 'limit' in b ? (b.limit ?? null) : null), kind: BUDGET_TITLES[kind] }))).sort((a, b) => Number(!!b.state) - Number(!!a.state));
}

/** Names a new budget could hold: callers and sources seen in the window, spaces, and each kind of work. */
function names(v: LoadView, kind: BudgetKind): string[] {
  if (kind === 'items') return (v.census?.spaces ?? []).map((s) => s.slug);
  if (kind === 'calls') return v.callers.filter((c) => !c.id.startsWith('person:')).map((c) => c.id);
  if (kind === 'changes') return ['people', 'agents', 'hub', ...v.writes.map((w) => w.source).filter((s) => !['people', 'agents', 'hub'].includes(s))];
  const answers = [...v.routes, ...v.tools].map((t) => t.name);
  return kind === 'p99' ? answers : [...answers, ...v.jobs.map((j) => j.name), ...v.loops.map((l) => l.name)];
}

const BUDGET_TITLES: Record<BudgetKind, string> = { calls: 'Calls each hour, by caller', changes: 'Item changes each hour, by source', items: 'Items, by space', p99: 'Milliseconds for 99 in 100 answers, by route or tool', statements: 'Statements a call, by work', share: 'Percent of database time, by work' };

export function adminLoadModel(v: LoadView, zone: string, health: HealthModel, bars: readonly TimeBar[], flame: Flame): AdminLoadModel {
  return {
    hours: v.hours,
    windows: WINDOWS.map((h) => ({ hours: h, label: WINDOW_WORDS[h] })),
    at: whenSaid(new Date().toISOString(), zone, 'minute'),
    counted: v.census ? `Holdings as counted ${v.census.day}` : 'Holdings not counted yet',
    stats: stats(v),
    ...checksModel(v, health, everyList(v, zone)),
    time: time(v, zone, bars, flame),
    budgets: {
      count: BUDGET_KINDS.reduce((s, k) => s + Object.keys(v.budgets[k]).length, 0),
      kinds: BUDGET_KINDS.map((kind) => ({
        kind,
        title: BUDGET_TITLES[kind],
        what: BUDGET_ADVICE[kind].what,
        warnOnly: WARN_ONLY.has(kind),
        placeholder: kind === 'items' ? 'A space, or * for every one' : kind === 'calls' || kind === 'changes' ? 'A caller or source, or * for every one' : 'A name as its row shows it, or * for every one',
        names: names(v, kind),
        rows: Object.entries(v.budgets[kind]).map(([name, b]) => budgetLine(v, kind, name, b.warn ?? null, 'limit' in b ? (b.limit ?? null) : null)),
      })),
    },
  };
}
