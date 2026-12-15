/**
 * What a widget kind or a rail place needs of a person before it applies
 * to them (VAN-5066 point 2). Pure, so the hub's reads and the app's draws
 * judge it the same way; the facts are read in `applies.ts`.
 */
import type { Need } from './kinds.ts';

/** A person's facts: an agent works for them, they hold work, they lead a program, they may see a goal this year. */
export type Facts = Readonly<Record<Exclude<Need, 'always'>, boolean>>;

/** Whether a need is met by a person's facts. */
export const meets = (need: Need, f: Facts): boolean => need === 'always' || f[need];

/** The rail places that show only once they apply, each with what it needs. */
export const RAIL_NEEDS = { mine: (f: Facts) => f.work, goals: (f: Facts) => f.goals, orchestrate: (f: Facts) => f.programs || f.agents, agents: (f: Facts) => f.agents } as const;
export type QuietPlace = keyof typeof RAIL_NEEDS;
