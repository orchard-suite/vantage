/**
 * The load in the Health room at /admin/health (VAN-3107, VAN-5048), as a model the app draws: what
 * the hub spends its time on and what it holds, over a window. The hub's
 * time each hour by area, the fullest hour and what filled it, Needs a
 * look (what we see, why it costs, what you can do), the budgets that warn
 * and refuse, then every list (admin-load-lists.ts). It reads the same
 * view and signals as the `load` text an agent reads.
 */
import { AREAS } from '../load/work.ts';
import { AREA_WORDS, WINDOWS, type LoadView, type Window } from '../load/view.ts';
import { count, said, took, type LoadSignal } from '../load/signals.ts';
import { BUDGET_ADVICE, BUDGET_KINDS, budgetState, EVERY, type BudgetKind } from '../load/budgets.ts';
import { everyList, whenSaid, type LoadFold } from './admin-load-lists.ts';
import type { HealthModel } from './health.ts';

const WINDOW_WORDS: Record<Window, string> = { 24: '24 hours', 168: '7 days', 720: '30 days' };
const LEVEL_WORDS: Record<LoadSignal['level'], string> = { limit: 'At its limit', warn: 'Past its warning', near: 'Near its warning', watch: 'Worth a look' };

/** One budget to read and change: its name, what is used of it now, and its numbers, null for none. */
export interface BudgetLine {
  readonly name: string;
  readonly label: string;
  readonly used: string;
  readonly state?: string;
  readonly warn: number | null;
  readonly limit: number | null;
}

export interface AdminLoadModel {
  readonly hours: number;
  readonly windows: readonly { readonly hours: number; readonly label: string }[];
  readonly counted: string;
  readonly stats: readonly (readonly [string, string])[];
  readonly bars: {
    readonly byDay: boolean;
    readonly cols: readonly { readonly title: string; readonly segs: readonly { readonly area: string; readonly pct: number }[] }[];
    readonly aria: string;
    readonly ends?: readonly [string, string];
    readonly key: readonly { readonly area: string; readonly title: string; readonly took: string; readonly share?: string }[];
    readonly peak?: string;
  };
  readonly signals: readonly { readonly tone: '' | 'warn' | 'bad'; readonly level: string; readonly title: string; readonly subject: string; readonly value: string; readonly budget?: string; readonly seen: string; readonly why: string; readonly fixes: readonly string[] }[];
  readonly budgets: {
    readonly open: boolean;
    readonly count: number;
    readonly kinds: readonly { readonly kind: BudgetKind; readonly title: string; readonly what: string; readonly placeholder: string; readonly names: readonly string[]; readonly rows: readonly BudgetLine[] }[];
  };
  readonly lists: readonly LoadFold[];
}

/** The Health room: the load, beneath the workers, failed jobs, the index, and the stores. */
export type HealthRoomModel = AdminLoadModel & { readonly health: HealthModel };

function bars(v: LoadView, zone: string): AdminLoadModel['bars'] {
  const byDay = v.hours > 168;
  const groups = new Map<string, { label: string } & Record<(typeof AREAS)[number], number>>();
  for (const h of v.hourly) {
    const key = byDay ? whenSaid(h.hour, zone, 'day') : h.hour;
    const g = groups.get(key) ?? { label: byDay ? key : whenSaid(h.hour, zone, 'hour'), people: 0, agents: 0, in: 0, jobs: 0 };
    for (const a of AREAS) g[a] += h[a];
    groups.set(key, g);
  }
  const cols = [...groups.values()];
  const total = (g: (typeof cols)[number]) => AREAS.reduce((s, a) => s + g[a], 0);
  const top = Math.max(0, ...cols.map(total));
  const sum = AREAS.reduce((s, a) => s + v.areas[a], 0);
  return {
    byDay,
    cols: cols.map((g) => ({
      title: `${g.label}: ${total(g) ? AREAS.filter((a) => g[a] > 0).map((a) => `${AREA_WORDS[a].title} ${took(g[a])}`).join(', ') : 'nothing'}`,
      segs: AREAS.filter((a) => g[a] > 0).map((a) => ({ area: a, pct: top ? Number(((g[a] / top) * 100).toFixed(2)) : 0 })),
    })),
    aria: `Hub time by ${byDay ? 'day' : 'hour'}: ${AREAS.map((a) => `${AREA_WORDS[a].title} ${took(v.areas[a])}`).join(', ')}`,
    ...(cols.length ? { ends: [cols[0]!.label, cols[cols.length - 1]!.label] as const } : {}),
    key: AREAS.map((a) => ({ area: a, title: AREA_WORDS[a].title, took: took(v.areas[a]), ...(sum ? { share: `${Math.round((v.areas[a] / sum) * 100)}%` } : {}) })),
    ...(v.peak && v.peak.ms ? { peak: `${whenSaid(v.peak.hour, zone, 'hour')}, ${took(v.peak.ms)} of hub time.${v.peak.top.length ? ` Most of it: ${v.peak.top.map((t) => `${t.name} (${took(t.ms)})`).join(', ')}.` : ''}` } : {}),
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

/** What a budget's name is used now, in the hour now running; items are counted per workspace by the census. */
function usedNow(v: LoadView, kind: BudgetKind, name: string): number | null {
  if (kind === 'items') {
    const spaces = v.census?.spaces ?? [];
    return name === EVERY ? Math.max(0, ...spaces.map((s) => s.items)) : (spaces.find((s) => s.slug === name || s.id === name)?.items ?? null);
  }
  const use = v.use[kind];
  if (name !== EVERY) return use[name]?.now ?? 0;
  return Math.max(0, ...Object.entries(use).filter(([n]) => kind !== 'calls' || !n.startsWith('person:')).map(([, u]) => u.now));
}

function budgetLine(v: LoadView, kind: BudgetKind, name: string, warn: number | null, limit: number | null): BudgetLine {
  const used = usedNow(v, kind, name);
  const state = used === null ? 'ok' : budgetState(used, { warn: warn ?? undefined, limit: limit ?? undefined });
  return {
    name,
    label: name === EVERY ? 'Every one' : name,
    used: `${kind === 'items' ? 'items in the workspace' : 'this hour'}: ${used === null ? 'not counted yet' : count(used)}`,
    ...(state !== 'ok' ? { state: state === 'limit' ? 'at its limit' : state === 'warn' ? 'past its warning' : 'near its warning' } : {}),
    warn,
    limit,
  };
}

/** One load budget with what is used of it now, for the Money room's meters. */
export interface LoadBudgetUse {
  readonly kind: BudgetKind;
  readonly label: string;
  readonly used: number | null;
  readonly warn: number | null;
  readonly limit: number | null;
}

export function loadBudgetUse(v: LoadView): LoadBudgetUse[] {
  return BUDGET_KINDS.flatMap((kind) => Object.entries(v.budgets[kind]).map(([name, b]) => ({ kind, label: name === EVERY ? 'Every one' : name, used: usedNow(v, kind, name), warn: b.warn ?? null, limit: b.limit ?? null })));
}

/** Names a new budget could hold: callers and sources seen in the window, and workspaces. */
function names(v: LoadView, kind: BudgetKind): string[] {
  if (kind === 'items') return (v.census?.spaces ?? []).map((s) => s.slug);
  if (kind === 'calls') return v.callers.filter((c) => !c.id.startsWith('person:')).map((c) => c.id);
  return ['people', 'agents', 'hub', ...v.writes.map((w) => w.source).filter((s) => !['people', 'agents', 'hub'].includes(s))];
}

export function adminLoadModel(v: LoadView, signals: readonly LoadSignal[], zone: string): AdminLoadModel {
  return {
    hours: v.hours,
    windows: WINDOWS.map((h) => ({ hours: h, label: WINDOW_WORDS[h] })),
    counted: v.census ? `Holdings as counted ${v.census.day}` : 'Holdings not counted yet',
    stats: stats(v),
    bars: bars(v, zone),
    signals: signals.map((s) => ({
      tone: s.level === 'limit' ? 'bad' : s.level === 'watch' ? '' : 'warn',
      level: LEVEL_WORDS[s.level],
      title: s.title,
      subject: s.subject,
      value: said(s.value, s.unit),
      ...(s.budget ? { budget: `warn ${count(s.budget.held.warn ?? 0)}${s.budget.held.limit ? `, limit ${count(s.budget.held.limit)}` : ''}` } : {}),
      seen: s.seen,
      why: s.why,
      fixes: s.fixes,
    })),
    budgets: {
      open: signals.some((s) => s.budget),
      count: BUDGET_KINDS.reduce((s, k) => s + Object.keys(v.budgets[k]).length, 0),
      kinds: BUDGET_KINDS.map((kind) => ({
        kind,
        title: kind === 'calls' ? 'Calls each hour, by caller' : kind === 'changes' ? 'Item changes each hour, by source' : 'Items, by workspace',
        what: BUDGET_ADVICE[kind].what,
        placeholder: kind === 'items' ? 'A workspace, or * for every one' : 'A caller or source, or * for every one',
        names: names(v, kind),
        rows: Object.entries(v.budgets[kind]).map(([name, b]) => budgetLine(v, kind, name, b.warn ?? null, b.limit ?? null)),
      })),
    },
    lists: everyList(v, zone),
  };
}
