/**
 * The Goals place (VAN-5054): goals across every workspace the reader may
 * see, cut by a switch. The switch lists Mine, then each scope on the
 * reader's own chain in the scope tree, nearest first, by that scope's own
 * name, up to everyone. A reader's chain starts at each scope whose
 * identity groups hold a team of theirs and each scope they steward, and
 * climbs to the root. The hub names no level of its own: a tree with one
 * root the chain reaches says everyone by that root's name. The page and
 * the text address `goals` read the same cut.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { listScopes, type Scope } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { findItem } from './access.ts';
import { goalOf, type GoalView } from './goal.ts';
import { sightOf, type SightGoal, type SightStep } from './goal-sight.ts';
import type { ItemState } from './state.ts';
import { goalSettings, SHAPE_WORDS } from './goal-settings.ts';
import type { KindDef } from './kinds.ts';
import { isOwner, stewardsOf } from './owner.ts';
import { find, type Row } from './read.ts';
import { runQuery } from './query-read.ts';
import type { FindQuery } from './where.ts';

/** The most goals one cut reads; a cut with more is narrowed by its filter. */
export const PLACE_MAX = 200;

/** How far above a cut its line is read: the goals a cut's goals are part of. */
const LINE_DEPTH = 8;

export const MINE_CUT = 'mine';
export const EVERYONE_CUT = 'everyone';

/** One choice of the switch. */
export interface Cut {
  /** What an address names it by: `mine`, `everyone`, or a scope's id. */
  readonly id: string;
  /** What the switch says: Mine, the scope's own name, or Everyone. */
  readonly name: string;
  readonly kind: 'mine' | 'scope' | 'everyone';
  /** The scope whose goals it reads, with every scope under it. */
  readonly scope?: string;
  /** The scope's level in the estate's own word: team, department. */
  readonly level?: string;
}

export interface Cuts {
  readonly cuts: readonly Cut[];
  /** The cut the place opens on: Mine for a person, their scope for its steward. */
  readonly opens: string;
}

/**
 * The switch for a reader: `homes` are the scopes they belong to and
 * `stewarded` the scopes they answer for. Pure, so a tree of any shape is
 * tested without a hub.
 */
export function cutsOf(tree: readonly Scope[], homes: readonly string[], stewarded: readonly string[]): Cuts {
  const byId = new Map(tree.map((s) => [s.id, s]));
  const up = (id: string): Scope[] => {
    const out: Scope[] = [];
    for (let at = byId.get(id); at && !out.includes(at); at = at.parent ? byId.get(at.parent) : undefined) out.push(at);
    return out;
  };
  const depth = (s: Scope): number => up(s.id).length;
  const chain = [...new Set([...homes, ...stewarded].flatMap((id) => up(id)))].sort((a, b) => depth(b) - depth(a) || a.name.localeCompare(b.name));
  const roots = tree.filter((s) => !s.parent || !byId.has(s.parent));
  // One root the chain reaches is the whole organization, said by its own name.
  const whole = roots.length === 1 && chain.includes(roots[0]!) ? roots[0] : undefined;
  const idOf = (s: Scope): string => (s === whole ? EVERYONE_CUT : s.id);
  const cuts: Cut[] = [
    { id: MINE_CUT, name: 'Mine', kind: 'mine' },
    ...chain.filter((s) => s !== whole).map((s): Cut => ({ id: s.id, name: s.name, kind: 'scope', scope: s.id, level: s.kind })),
    whole ? { id: EVERYONE_CUT, name: whole.name, kind: 'everyone', level: whole.kind } : { id: EVERYONE_CUT, name: 'Everyone', kind: 'everyone' },
  ];
  const top = stewarded.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])).sort((a, b) => depth(a) - depth(b) || a.name.localeCompare(b.name))[0];
  return { cuts, opens: top ? idOf(top) : MINE_CUT };
}

/** The switch for the caller, read from the scope tree, their teams, and the tree's stewards. */
export async function cutsFor(ctx: AppContext, p: Principal): Promise<Cuts> {
  const tree = await listScopes(ctx.dbRead, p.orgId, (await scopeSetting(ctx.dbRead, p.orgId)).source);
  if (!tree.length) return cutsOf([], [], []);
  const [groups, stewards] = await Promise.all([
    p.teamIds.length ? ctx.dbRead.query<{ g: string }>('select external_group as g from teams where org_id = $1 and id = any($2::text[]) and external_group is not null', [p.orgId, [...p.teamIds]]) : Promise.resolve([]),
    stewardsOf(ctx.dbRead, p.orgId, tree.map((s) => s.id)),
  ]);
  const mine = new Set(groups.map((r) => r.g));
  const homes = tree.filter((s) => (s.groups ?? []).some((g) => mine.has(g))).map((s) => s.id);
  const stewarded = tree.filter((s) => isOwner(stewards.get(s.id) ?? null, p)).map((s) => s.id);
  return cutsOf(tree, homes, stewarded);
}

/** The cut an address names, or the one the place opens on; a name the switch does not hold is refused with the ones it does. */
export function cutNamed(cs: Cuts, id: string | undefined): Cut {
  const cut = cs.cuts.find((c) => c.id === (id ?? cs.opens));
  if (!cut) throw badRequest(`${id} is not a cut of your goals; yours are ${cs.cuts.map((c) => c.id).join(', ')}`);
  return cut;
}

/** One goal of a cut. */
export interface PlaceGoal {
  readonly row: Row;
  readonly goal: GoalView;
  /** The key of the goal it sits under: the first goal it is part of. */
  readonly parent?: string;
}

/** A goal above a cut, on the line of a goal in it: what any reader of that goal sees of it (VAN-2035), and nothing more. */
export interface AboveGoal {
  readonly goal: SightGoal;
  /** Its kind's address, for the kind's own words. */
  readonly kind?: string;
  readonly parent?: string;
}

export interface PlaceGoals {
  readonly goals: readonly PlaceGoal[];
  /** The line above the cut: each goal a goal of the cut is part of, to the top. */
  readonly above: readonly AboveGoal[];
  /** How many goals the cut holds, with the filter in force; more than it shows past `PLACE_MAX`. */
  readonly total: number;
  /** Why the reader's filter was not read; the cut then shows without it. */
  readonly error?: string;
}

/** What a cut narrows a read of goals to. */
export const cutQuery = (cut: Cut, year: number): FindQuery => ({ bases: ['goal'], year, ...(cut.kind === 'mine' ? { owner: 'me' } : {}), ...(cut.scope ? { scope: cut.scope } : {}) });

/** A cut's goals for a year, narrowed by the reader's filter, with the line above them. */
export async function placeGoals(ctx: AppContext, p: Principal, cut: Cut, year: number, query?: string): Promise<PlaceGoals> {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw badRequest('a year is four digits, 2000 to 2100');
  const within = cutQuery(cut, year);
  let error: string | undefined;
  const page = query?.trim()
    ? await runQuery(ctx, p, query, { within, limit: PLACE_MAX }).catch(async (err: unknown) => {
        error = (err as Error).message;
        return find(ctx, p, { ...within, limit: PLACE_MAX });
      })
    : await find(ctx, p, { ...within, limit: PLACE_MAX });
  const items = new Map<string, ItemState>();
  const goals = await Promise.all(
    page.rows.map(async (row): Promise<PlaceGoal> => {
      const item = (await findItem(ctx, p, row.key)).item;
      items.set(row.key, item);
      const goal = await goalOf(ctx, p, item);
      const parent = goal.parents[0]?.key;
      return { row, goal, ...(parent ? { parent } : {}) };
    }),
  );
  const held = new Set(goals.map((g) => g.row.key));
  // One goal under each parent the cut does not hold reads that parent's line: goals that share a parent share its line.
  const under = new Map<string, PlaceGoal>();
  for (const g of goals) if (g.parent && !held.has(g.parent) && !under.has(g.parent)) under.set(g.parent, g);
  const above = new Map<string, AboveGoal>();
  await Promise.all(
    [...under].map(async ([parent, child]) => {
      let steps = (await sightOf(ctx, p, items.get(child.row.key)!)).above;
      let key: string | undefined = parent;
      for (let depth = 0; key && depth < LINE_DEPTH; depth++) {
        const step: SightStep | undefined = steps.find((s) => s.goal?.key === key);
        if (!step?.goal || held.has(step.goal.key)) break;
        const up = step.above.find((s) => s.goal)?.goal?.key;
        if (!above.has(step.goal.key)) above.set(step.goal.key, { goal: step.goal, ...(up ? { parent: up } : {}) });
        steps = step.above;
        key = up;
      }
    }),
  );
  const kinds = above.size ? new Map((await ctx.dbRead.query<{ key: string; address: string }>('select i.key, k.address from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.key = any($2::text[])', [p.orgId, [...above.keys()]])).map((r) => [r.key, r.address])) : new Map<string, string>();
  return { goals, above: [...above.values()].map((a) => ({ ...a, ...(kinds.has(a.goal.key) ? { kind: kinds.get(a.goal.key)! } : {}) })), total: page.total, ...(error ? { error } : {}) };
}

/** A goal read by its shape (VAN-5054): one with child goals, one with a measure and none, or neither. */
export type GoalShape = 'parent' | 'leaf' | 'plain';

export function shapeOf(g: Pick<GoalView, 'children' | 'measure'>): GoalShape {
  if (g.children.total > 0) return 'parent';
  return g.measure.target !== undefined || g.measure.readings > 0 ? 'leaf' : 'plain';
}

/** A shape's word, from the kind's own words: Objective and Key result where the kind names none. */
export function wordOf(shape: GoalShape, def: Pick<KindDef, 'goals'> | undefined): string {
  const words = def ? goalSettings(def).words : SHAPE_WORDS;
  return shape === 'parent' ? words.parent : shape === 'leaf' ? words.leaf : 'Goal';
}

/** A goal's word for its shape. */
export const shapeWord = (g: Pick<GoalView, 'children' | 'measure'>, def: Pick<KindDef, 'goals'> | undefined): string => wordOf(shapeOf(g), def);

/** A goal that is part of nothing: no goal above it and none under it. */
export const standsApart = (g: Pick<GoalView, 'children' | 'parents'>): boolean => g.parents.length === 0 && g.children.total === 0;
