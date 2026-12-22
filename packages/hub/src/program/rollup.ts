/**
 * How a program stands, in one grade and a weight, so a department or the
 * organization lists the programs under it worst first (VAN-0003). A
 * program is at risk when a milestone is, when work is overdue, when a
 * line of its standard departs with no exception, or when a risk is
 * highly exposed; it is one to watch when anything else waits on people
 * or on another chain; otherwise it is on track.
 */
import type { ProgramFacts } from './facts.ts';
import type { ProgramSteer } from '../steering/card.ts';

/** A risk this exposed or more (of 25) counts against a program's health. */
export const HIGH_EXPOSURE = 15;

export const GRADES = ['at risk', 'watch', 'on track'] as const;
export type Grade = (typeof GRADES)[number];

export interface Health {
  readonly grade: Grade;
  /** Higher is worse; it orders programs of one grade. */
  readonly weight: number;
  /** The few counts that set it, in words. */
  readonly why: readonly string[];
}

export function healthOf(f: ProgramFacts): Health {
  const atRisk = f.milestones.rows.filter((m) => m.atRisk).length;
  const refused = f.departures.rows.filter((d) => d.address.startsWith('standard/')).length;
  const exposed = f.risks.rows.filter((r) => (r.exposure ?? 0) >= HIGH_EXPOSURE).length;
  const high = f.insights.rows.filter((i) => i.severity === 'high').length;
  const signals: readonly (readonly [number, number, string, string])[] = [
    [atRisk, 5, 'milestone at risk', 'milestones at risk'],
    [f.overdue.total, 3, 'item overdue', 'items overdue'],
    [refused, 3, 'departure with no exception', 'departures with no exception'],
    [exposed, 2, `risk exposed ${HIGH_EXPOSURE} or more`, `risks exposed ${HIGH_EXPOSURE} or more`],
    [f.waits.total, 2, 'chain held by a wait', 'chains held by a wait'],
    [high, 2, 'high insight', 'high insights'],
    [f.asks.total + f.proposals.total, 1, 'ask waiting on people', 'asks waiting on people'],
    [f.requests.total, 1, 'request not triaged', 'requests not triaged'],
    [f.aging.total, 1, 'item aging', 'items aging'],
    [f.orphan.total, 1, 'orphan: released, and nobody has a turn', 'orphans: released, and nobody has a turn'],
    [f.unproven.total, 1, 'item done, awaiting proof', 'items done, awaiting proof'],
  ];
  const weight = signals.reduce((s, [n, w]) => s + n * w, 0);
  const grade: Grade = atRisk || f.overdue.total || refused || exposed ? 'at risk' : weight ? 'watch' : 'on track';
  return { grade, weight, why: signals.filter(([n]) => n > 0).map(([n, , one, many]) => `${n} ${n === 1 ? one : many}`) };
}

export interface ProgramRow {
  readonly scope: string;
  readonly name: string;
  /** The estate's word for its level: department, team, program. */
  readonly kind?: string;
  readonly health: Health;
  /** Nothing is tracked in it: no lineup, nothing filed or shipped in two weeks, and nothing that weighs on its grade. */
  readonly quiet?: boolean;
  /** Its load, last touch, and share under the scope's steering (VAN-3086), when the scope steers. */
  readonly steer?: ProgramSteer;
}

/** Programs worst first: by grade, then by weight, then by name. */
export function worstFirst<T extends ProgramRow>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => GRADES.indexOf(a.health.grade) - GRADES.indexOf(b.health.grade) || b.health.weight - a.health.weight || a.name.localeCompare(b.name) || a.scope.localeCompare(b.scope));
}

/** A scope with nothing tracked in it, so its grade says nothing. */
export const quietOf = (f: ProgramFacts, h: Health): boolean => h.weight === 0 && f.pulse.shipped === 0 && f.pulse.filed === 0 && f.roadmap.length === 0 && f.next.length === 0;
