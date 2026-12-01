/**
 * How a scope steers work across the programs under it (VAN-3086): a cap
 * and a floor for every program, each program's own over them, a target
 * share, how long a program may go untouched, and the lineup. A program is
 * a scope directly under the steering scope; an item belongs to the program
 * whose tree holds its scope (its own, else its workspace's).
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';

/** The most items one lineup holds. */
export const LINEUP_MAX = 500;

const cap = z.number().int().min(1).max(1000).describe('The most items in progress at once');
const floor = z.number().int().min(0).max(1000).describe('At least this many moving while it has ready work');

export const ProgramLimitsSchema = z
  .object({
    cap: cap.optional(),
    floor: floor.optional(),
    share: z.number().min(0).max(100).optional().describe("Its target share of the department's work this month, in percent"),
  })
  .strict();
export type ProgramLimits = z.output<typeof ProgramLimitsSchema>;

export const RulesSchema = z
  .object({
    cap: cap.optional().describe('The cap of every program under the scope that names none of its own'),
    floor: floor.optional().describe('The floor of every program under the scope that names none of its own'),
    quiet_days: z.number().int().min(1).max(365).optional().describe('A program untouched this many days is flagged quiet'),
    programs: z.record(z.string().min(1), ProgramLimitsSchema).optional().describe('A program by its scope id, over the defaults'),
  })
  .strict();
export type Rules = z.output<typeof RulesSchema>;

/** One steering scope as stored: its rules, and its lineup as item ids in order. */
export interface Steering {
  readonly scope: string;
  readonly rules: Rules;
  readonly lineup: readonly string[];
}

/** Every scope that steers, by id. */
export async function steeringOf(db: Db, orgId: string): Promise<Map<string, Steering>> {
  const rows = await db.query<{ scope: string; rules: unknown; lineup: string[] }>('select scope, rules, lineup from steering where org_id = $1 order by scope', [orgId]);
  return new Map(rows.map((r) => [r.scope, { scope: r.scope, rules: RulesSchema.catch({}).parse(r.rules), lineup: r.lineup }]));
}

/** A program's cap, floor, and share: its own, else the scope's default. */
export function limitsOf(rules: Rules, program: string): ProgramLimits {
  const own = rules.programs?.[program] ?? {};
  const cap = own.cap ?? rules.cap;
  const floor = own.floor ?? rules.floor;
  return { ...(cap !== undefined ? { cap } : {}), ...(floor !== undefined ? { floor } : {}), ...(own.share !== undefined ? { share: own.share } : {}) };
}

/** The tree as parents, for walking up from a scope. */
export async function parentsOf(db: Db, orgId: string): Promise<Map<string, string | null>> {
  return new Map((await db.query<{ id: string; parent: string | null }>('select id, parent from scopes where org_id = $1', [orgId])).map((r) => [r.id, r.parent]));
}

/** Where an item sits under one steering scope: the scope, and the program directly under it (none for an item in the scope itself). */
export interface Seat {
  readonly dept: string;
  readonly program?: string;
}

/** A seat's key, for maps of programs. */
export const seatKey = (s: Seat): string => `${s.dept}>${s.program ?? ''}`;

/** Every steering scope above a scope, nearest first, each with the program the scope sits in there. */
export function seatsOf(scope: string | null, parents: ReadonlyMap<string, string | null>, steering: ReadonlyMap<string, Steering>): Seat[] {
  const out: Seat[] = [];
  let prev: string | undefined;
  const seen = new Set<string>();
  for (let at: string | null | undefined = scope; at && !seen.has(at); at = parents.get(at)) {
    seen.add(at);
    if (steering.has(at)) out.push(prev === undefined ? { dept: at } : { dept: at, program: prev });
    prev = at;
  }
  return out;
}

/** One scope's lineup as item ids in order; empty when it keeps none. */
export async function lineupOf(db: Db, orgId: string, scope: string): Promise<string[]> {
  return (await db.query<{ lineup: string[] }>('select lineup from steering where org_id = $1 and scope = $2', [orgId, scope]))[0]?.lineup ?? [];
}

/** Whether any scope in the organization steers. */
export async function anySteering(db: Db, orgId: string): Promise<boolean> {
  return (await db.query('select 1 from steering where org_id = $1 limit 1', [orgId])).length > 0;
}
