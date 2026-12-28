/**
 * Needs a look (VAN-3107): every check that is not fine (checks.ts), each
 * with what we see, why it costs, and what you can do, worst first. The
 * Health room and the `load` text both say these. The words a number is
 * said in live here too.
 */
import type { Budget, BudgetKind } from './budgets.ts';
import { FAMILIES, isWrong, worstFirst, type Check, type FamilyId, type Unit } from './checks.ts';
import type { SplitLine } from './view.ts';
import { PARTS, type Part } from './work.ts';

/** At or past its budget, or outside its own normal. */
export type SignalLevel = 'over' | 'off';
export type SignalUnit = Unit;

export interface LoadSignal {
  readonly level: SignalLevel;
  readonly family: FamilyId;
  /** The family in a word, as a row names it: Route, Loop, Job. */
  readonly kind: string;
  /** What it is about, as a person reads it. */
  readonly subject: string;
  readonly title: string;
  /** Which of its numbers this is. */
  readonly measure: string;
  readonly value: number;
  readonly unit: SignalUnit;
  /** The budget an admin set that it is held to. */
  readonly budget?: { readonly kind: BudgetKind; readonly held: Budget; readonly name: string };
  /** The number it is held to, an admin's or the hub's own. */
  readonly at?: number;
  readonly normal?: readonly [number, number];
  readonly seen: string;
  readonly why: string;
  readonly fixes: readonly string[];
  /** The time it costs over the window, which orders signals of one level. */
  readonly ms: number;
}

export const count = (n: number): string => Math.round(n).toLocaleString('en-US');

export function bytes(n: number): string {
  if (n < 1024) return `${count(n)} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

/** A length of time as a person reads it. */
export function took(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${m}m ${Math.round((ms % 60_000) / 1000)}s`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function said(value: number, unit: SignalUnit): string {
  if (unit === 'percent') return `${(value * 100).toFixed(value < 0.1 ? 1 : 0)}%`;
  if (unit === 'bytes') return bytes(value);
  if (unit === 'ms') return took(value);
  if (unit === 'chars') return `${count(value)} chars`;
  return value > 0 && value < 10 && !Number.isInteger(value) ? value.toFixed(1) : count(value);
}

/** Where most of a kind of work's time went, said in a few words. */
export function splitSaid(s: SplitLine | undefined): string {
  if (!s || !s.count) return '';
  const parts = [...PARTS, 'own' as const].map((p) => [p, s.parts[p] ?? 0] as const).filter(([, ms]) => ms > 0).sort((a, b) => b[1] - a[1]);
  const top = parts[0];
  if (!top) return '';
  const word: Record<Part | 'own', string> = { db: 'the database', pool: 'the wait for a database connection', files: 'the file store', render: 'drawing', search: 'search', outbound: 'calls out', own: "the hub's own code" };
  const each = s.work.startsWith('job:') ? 'a run' : 'a call';
  const per = top[1] / s.count;
  const wall = s.ms / s.count;
  const statements = top[0] === 'db' && s.statements ? `, ${count(s.statements / s.count)} statements` : '';
  // A part's time adds up the calls it made side by side, so it can pass the work's own time: say both, never the sum as if it were the wait.
  if (per > wall) return ` Most of its time is ${word[top[0]]}: ${took(wall)} ${each}, in which ${took(per)} of ${word[top[0]]} ran side by side${statements}.`;
  return ` Most of its time is ${word[top[0]]} (${took(per)} ${each}${statements}).`;
}

const ONE = new Map<FamilyId, string>(FAMILIES.map((f) => [f.id, f.one]));

/** Every check that is not fine, worst first. */
export function loadSignals(v: { readonly checks: readonly Check[] }): LoadSignal[] {
  return worstFirst(v.checks.filter((c) => isWrong(c.state) && c.advice)).map((c) => {
    const m = c.measures[c.lead]!;
    const a = c.advice!;
    return {
      level: c.state === 'over' ? 'over' : 'off',
      family: c.family,
      kind: ONE.get(c.family) ?? '',
      subject: c.label ?? c.name,
      title: a.title,
      measure: m.label,
      value: m.value,
      unit: m.unit,
      ...(m.budget?.set ? { budget: m.budget.set } : {}),
      ...(m.budget ? { at: m.budget.at } : {}),
      ...(m.normal ? { normal: m.normal } : {}),
      seen: a.seen,
      why: a.why,
      fixes: a.fixes,
      ms: c.ms,
    };
  });
}
