/**
 * What a widget kind or a rail place needs of a person before it applies
 * to them (VAN-5066 point 2). Pure, so the hub's reads and the app's draws
 * judge it the same way; the facts are read in `applies.ts`.
 */
import type { Need } from './kinds.ts';

/** A person's facts: an agent works for them, they hold work, they lead a program, they may see a goal this year; and `asker`, they ask other spaces for things and write in none but their own, so what they asked is their home (VAN-3155 point 14); and `desk`, they work a service desk, or only read its numbers; and `catalog`, this hub reads the estate's catalog, so an item can say which thing of it it is about. */
export type Facts = Readonly<Record<Exclude<Need, 'always'>, boolean>> & { readonly asker?: true; readonly desk?: 'works' | 'reads'; readonly catalog?: true };

/** Whether a need is met by a person's facts. */
export const meets = (need: Need, f: Facts): boolean => need === 'always' || f[need];

/** The rail places that show only once they apply, each with what it needs. */
export const RAIL_NEEDS = { orchestrate: (f: Facts) => f.work || f.programs || f.agents, goals: (f: Facts) => f.goals } as const;
export type QuietPlace = keyof typeof RAIL_NEEDS;
