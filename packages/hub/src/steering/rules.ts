/**
 * How a scope steers work across the programs under it (VAN-3086): a cap
 * and a floor for every program, each program's own over them, a target
 * share, how long a program may go untouched, and the lineup. A program is
 * a scope of kind `program` anywhere beneath the steering scope, the
 * outermost one where programs nest; in a tree with no program kinds below
 * the steering scope, the scopes directly under it. An item belongs to the
 * program whose tree holds its scope (its own, else its workspace's).
 */
import { shared } from '../shared/held.ts';
import { z } from 'zod';
import { scopeRows } from '../scopes/repo.ts';
import type { Db } from '../db/db.ts';

/** The most items one lineup holds. */
export const LINEUP_MAX = 500;

const cap = z.number().int().min(1).max(1000).describe('The most items in progress at once');
const walkins = z.number().int().min(0).max(1000).describe('The most walk-in orders running at once: sessions that claimed work outside any order (VAN-3172)');
const floor = z.number().int().min(0).max(1000).describe('At least this many moving while it has ready work');
const builders = z.number().int().min(1).max(1000).describe('The most builders at work at once under the scope, across all its programs; on the root scope, the estate\'s (VAN-3200)');
const hours = z.number().min(0.5).max(100_000).multipleOf(0.5).describe('Its committed hours a week, to the half hour: a roadmap says how the work it holds in now stands against them (VAN-3050)');

const why = z.string().trim().min(1).max(200).describe('Why the cap holds, in words a person reads on the roadmap: the record that set it, and when it lifts');

const until = z.string().trim().regex(/^[A-Za-z][A-Za-z0-9]*-\d+$/, 'an item key or a record citation').describe('What ends the cap: an item, lifted when it is done, or a decision record, lifted when it is deprecated, superseded, or declined (VAN-3173)');

export const ProgramLimitsSchema = z
  .object({
    cap: cap.optional(),
    walkins: walkins.optional(),
    floor: floor.optional(),
    share: z.number().min(0).max(100).optional().describe("Its target share of the department's work this month, in percent"),
    why: why.optional(),
    until: until.optional(),
  })
  .strict();
export type ProgramLimits = z.output<typeof ProgramLimitsSchema>;

export const RulesSchema = z
  .object({
    cap: cap.optional().describe('The cap of every program under the scope that names none of its own'),
    walkins: walkins.optional().describe('The walk-in limit of every program under the scope that names none of its own'),
    floor: floor.optional().describe('The floor of every program under the scope that names none of its own'),
    builders: builders.optional(),
    why: why.optional(),
    until: until.optional().describe('What ends the default cap'),
    hours: hours.optional(),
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

/** Every scope with an entry at `steering`, by id, whether it steers or only states its hours. */
export async function entriesOf(db: Db, orgId: string): Promise<Map<string, Steering>> {
  const rows = await shared(db, orgId, ['rules'], 'steering', () => db.query<{ scope: string; rules: unknown; lineup: string[] }>('select scope, rules, lineup from steering where org_id = $1 order by scope', [orgId]));
  return new Map(rows.map((r) => [r.scope, { scope: r.scope, rules: RulesSchema.catch({}).parse(r.rules), lineup: r.lineup }]));
}

/** Whether an entry steers work: one that states only the scope's hours says what it can carry, and orders nothing. */
const steers = (s: Steering): boolean => s.lineup.length > 0 || Object.keys(s.rules).some((k) => k !== 'hours');

/** Every scope that steers, by id. */
export async function steeringOf(db: Db, orgId: string): Promise<Map<string, Steering>> {
  return new Map([...(await entriesOf(db, orgId))].filter(([, s]) => steers(s)));
}

/** A program's cap, walk-in limit, floor, and share: its own, else the scope's default. */
export function limitsOf(rules: Rules, program: string): ProgramLimits {
  const own = rules.programs?.[program] ?? {};
  const cap = own.cap ?? rules.cap;
  const floor = own.floor ?? rules.floor;
  const walkins = own.walkins ?? rules.walkins;
  const why = own.cap !== undefined ? own.why : (own.why ?? rules.why);
  const until = own.cap !== undefined ? own.until : (own.until ?? rules.until);
  return { ...(cap !== undefined ? { cap } : {}), ...(walkins !== undefined ? { walkins } : {}), ...(floor !== undefined ? { floor } : {}), ...(own.share !== undefined ? { share: own.share } : {}), ...(why ? { why } : {}), ...(until ? { until } : {}) };
}

/** The scope tree: each scope's parent, for walking up, and its kind. */
export interface Tree {
  readonly parents: ReadonlyMap<string, string | null>;
  readonly kinds: ReadonlyMap<string, string>;
}

/** The tree as parents, for walking up from a scope. */
export async function parentsOf(db: Db, orgId: string): Promise<Map<string, string | null>> {
  return new Map((await treeOf(db, orgId)).parents);
}

export async function treeOf(db: Db, orgId: string): Promise<Tree> {
  const rows = await scopeRows(db, orgId);
  return { parents: new Map(rows.map((r) => [r.id, r.parent ?? null])), kinds: new Map(rows.map((r) => [r.id, r.kind])) };
}

/** The kind that marks a program in the tree. */
const PROGRAM_KIND = 'program';
export const isProgramKind = (kind: string | undefined): boolean => kind?.trim().toLowerCase() === PROGRAM_KIND;
export const isProgram = (tree: Tree, id: string): boolean => isProgramKind(tree.kinds.get(id));

/** The path from a scope up to, not including, `dept`; undefined when the scope is not under it. */
function pathUnder(scope: string, dept: string, parents: ReadonlyMap<string, string | null>): string[] | undefined {
  const path: string[] = [];
  const seen = new Set<string>();
  for (let at: string | null | undefined = scope; at && !seen.has(at); at = parents.get(at)) {
    if (at === dept) return path;
    seen.add(at);
    path.push(at);
  }
  return undefined;
}

const kindedCache = new WeakMap<Tree, Map<string, boolean>>();

/** Whether a steering scope finds its programs by kind: some scope of kind `program` lies beneath it. */
function byKind(dept: string, tree: Tree): boolean {
  const memo = kindedCache.get(tree) ?? new Map<string, boolean>();
  kindedCache.set(tree, memo);
  let kinded = memo.get(dept);
  if (kinded === undefined) {
    kinded = [...tree.kinds.keys()].some((id) => id !== dept && isProgram(tree, id) && pathUnder(id, dept, tree.parents) !== undefined);
    memo.set(dept, kinded);
  }
  return kinded;
}

/** The program a path under `dept` sits in: the outermost `program` scope on it, or the scope directly under `dept` in a tree with none. */
function programOn(path: readonly string[], kinded: boolean, tree: Tree): string | undefined {
  if (!kinded) return path[path.length - 1];
  for (let n = path.length - 1; n >= 0; n--) if (isProgram(tree, path[n]!)) return path[n];
  return undefined;
}

/** The programs a steering scope steers, in the tree's order. */
export function programsOf(dept: string, tree: Tree): string[] {
  const kinded = byKind(dept, tree);
  const out: string[] = [];
  for (const id of tree.parents.keys()) {
    const path = id === dept ? undefined : pathUnder(id, dept, tree.parents);
    if (path && programOn(path, kinded, tree) === id) out.push(id);
  }
  return out;
}

/** Where an item sits under one steering scope: the scope, and the program it falls in there (none for an item under no program). */
export interface Seat {
  readonly dept: string;
  readonly program?: string;
}

/** A seat's key, for maps of programs. */
export const seatKey = (s: Seat): string => `${s.dept}>${s.program ?? ''}`;

/** Every steering scope above a scope, nearest first, each with the program the scope sits in there. */
export function seatsOf(scope: string | null, tree: Tree, steering: ReadonlyMap<string, Steering>): Seat[] {
  const out: Seat[] = [];
  const path: string[] = [];
  const seen = new Set<string>();
  for (let at: string | null | undefined = scope; at && !seen.has(at); at = tree.parents.get(at)) {
    seen.add(at);
    if (steering.has(at)) {
      const program = programOn(path, byKind(at, tree), tree);
      out.push(program === undefined ? { dept: at } : { dept: at, program });
    }
    path.push(at);
  }
  return out;
}

/** One scope's lineup as item ids in order; empty when it keeps none. */
export async function lineupOf(db: Db, orgId: string, scope: string): Promise<string[]> {
  return (await db.query<{ lineup: string[] }>('select lineup from steering where org_id = $1 and scope = $2', [orgId, scope]))[0]?.lineup ?? [];
}

/** Whether any scope in the organization steers. */
export async function anySteering(db: Db, orgId: string): Promise<boolean> {
  return (await steeringOf(db, orgId)).size > 0;
}
