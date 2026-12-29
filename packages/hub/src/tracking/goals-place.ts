/**
 * The Goals place (VAN-5054, VAN-5078): goals across every workspace the reader may
 * see, cut by a switch. The switch lists everyone first, then each scope on
 * the reader's own chain in the scope tree, from the top down, by that
 * scope's own name, then Mine; it lists only a cut that holds a goal the
 * reader may see that year, so no choice opens on an empty page. A reader's
 * chain starts at each scope whose identity groups hold a team of theirs
 * and each scope they steward, and climbs to the root. The hub names no
 * level of its own: a tree with one root the chain reaches says everyone by
 * that root's name. The page and the text address `goals` read the same cut.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { listScopes, type Scope } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { findItem, reachOf } from './access.ts';
import { goalOf, type GoalView } from './goal.ts';
import { sightOf, type SightGoal, type SightStep } from './goal-sight.ts';
import type { ItemState } from './state.ts';
import { goalSettings, SHAPE_WORDS } from './goal-settings.ts';
import type { KindDef } from './kinds.ts';
import { isOwner, stewardsOf } from './owner.ts';
import { find, type Row } from './read.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { runQuery } from './query-read.ts';
import { itemWhere, type FindQuery } from './where.ts';

/** The most goals one cut reads; a cut with more is narrowed by its filter. */
export const PLACE_MAX = 200;

/** How far above a cut its line is read: the goals a cut's goals are part of. */
const LINE_DEPTH = 8;

export const MINE_CUT = 'mine';
export const EVERYONE_CUT = 'everyone';
/** A space's cut is named `space:` and its slug: a space's Goals line opens the place on it, so there is one Goals page. */
export const SPACE_CUT = 'space:';

/** One choice of the switch. */
export interface Cut {
  /** What an address names it by: `mine`, `everyone`, or a scope's id. */
  readonly id: string;
  /** What the switch says: Mine, the scope's own name, a space's name, or Everyone. */
  readonly name: string;
  readonly kind: 'mine' | 'scope' | 'space' | 'everyone';
  /** The workspace whose goals a space's cut reads, by id. */
  readonly workspace?: string;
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
 * The switch for a reader, before it knows which cuts hold goals: `homes`
 * are the scopes they belong to and `stewarded` the scopes they answer for.
 * Everyone first, then their chain from the top down, then Mine. Pure, so a
 * tree of any shape is tested without a hub.
 */
export function cutsOf(tree: readonly Scope[], homes: readonly string[], stewarded: readonly string[]): Cuts {
  const byId = new Map(tree.map((s) => [s.id, s]));
  const up = (id: string): Scope[] => {
    const out: Scope[] = [];
    for (let at = byId.get(id); at && !out.includes(at); at = at.parent ? byId.get(at.parent) : undefined) out.push(at);
    return out;
  };
  const depth = (s: Scope): number => up(s.id).length;
  const chain = [...new Set([...homes, ...stewarded].flatMap((id) => up(id)))].sort((a, b) => depth(a) - depth(b) || a.name.localeCompare(b.name));
  const roots = tree.filter((s) => !s.parent || !byId.has(s.parent));
  // One root the chain reaches is the whole organization, said by its own name.
  const whole = roots.length === 1 && chain.includes(roots[0]!) ? roots[0] : undefined;
  const idOf = (s: Scope): string => (s === whole ? EVERYONE_CUT : s.id);
  const cuts: Cut[] = [
    whole ? { id: EVERYONE_CUT, name: whole.name, kind: 'everyone', level: whole.kind } : { id: EVERYONE_CUT, name: 'Everyone', kind: 'everyone' },
    ...chain.filter((s) => s !== whole).map((s): Cut => ({ id: s.id, name: s.name, kind: 'scope', scope: s.id, level: s.kind })),
    { id: MINE_CUT, name: 'Mine', kind: 'mine' },
  ];
  const top = stewarded.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])).sort((a, b) => depth(a) - depth(b) || a.name.localeCompare(b.name))[0];
  return { cuts, opens: top ? idOf(top) : MINE_CUT };
}

/**
 * The cuts of a switch that hold a goal for `year` the reader may see, given
 * the scopes that hold one (`holding`): a scope cut holds one when a scope at
 * or under it does. Pure, so a tree of any shape is tested without a hub.
 */
export function cutsHolding(tree: readonly Scope[], cuts: readonly Cut[], holding: ReadonlySet<string>, mine: boolean, everyone: boolean): Set<string> {
  const kids = new Map<string, string[]>();
  for (const s of tree) if (s.parent) kids.set(s.parent, [...(kids.get(s.parent) ?? []), s.id]);
  const holds = (id: string, seen = new Set<string>()): boolean => !seen.has(id) && (seen.add(id), holding.has(id) || (kids.get(id) ?? []).some((k) => holds(k, seen)));
  return new Set(cuts.filter((c) => (c.kind === 'mine' ? mine : c.kind === 'everyone' ? everyone : holds(c.scope!))).map((c) => c.id));
}

/**
 * The switch with only the cuts that hold goals (VAN-5078), and where it
 * opens: a steward's own scope, else Mine, else the nearest cut up the
 * reader's chain that holds goals (VAN-5066 point 3), else everyone. A cut
 * an address names stays, so another year of it still opens; a switch with
 * nothing to show keeps everyone, so the page says why it is empty.
 */
export function narrowed(cs: Cuts, held: ReadonlySet<string>, named?: string): Cuts {
  const cuts = cs.cuts.filter((c) => held.has(c.id) || c.id === named);
  const nearest = [...cs.cuts].reverse().find((c) => c.kind === 'scope' && held.has(c.id));
  const opens = held.has(cs.opens) ? cs.opens : held.has(MINE_CUT) ? MINE_CUT : (nearest?.id ?? EVERYONE_CUT);
  return { cuts: cuts.length ? cuts : cs.cuts.filter((c) => c.kind === 'everyone'), opens };
}

/** The scopes under each root the reader's switch reaches that hold a goal for `year` the reader may see, each goal by its own scope or its space's. */
async function goalScopes(ctx: AppContext, p: Principal, roots: readonly string[], year: number): Promise<Set<string>> {
  const reach = await reachOf(ctx, p);
  const found = await Promise.all(
    roots.map(async (scope) => {
      const { where, params } = await itemWhere(ctx, p, { bases: ['goal'], year, scope }, reach);
      return ctx.dbRead.query<{ s: string }>(`select distinct coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id)) as s from items i join item_kinds k on k.id = i.kind_id where ${where.join(' and ')}`, params);
    }),
  );
  return new Set(found.flat().map((r) => r.s));
}

/** Whether a cut that names no scope holds a goal this year the reader may see. */
async function holdsGoals(ctx: AppContext, p: Principal, cut: Cut, year: number): Promise<boolean> {
  const { where, params } = await itemWhere(ctx, p, cutQuery(cut, year), await reachOf(ctx, p));
  return (await ctx.dbRead.query(`select 1 as x from items i join item_kinds k on k.id = i.kind_id where ${where.join(' and ')} limit 1`, params)).length > 0;
}

/** The switch for the caller, read from the scope tree, their teams, and the tree's stewards, with only the cuts that hold goals for `year`; a cut an address names stays. */
export async function cutsFor(ctx: AppContext, p: Principal, year: number, named?: string): Promise<Cuts> {
  const { cs, tree } = await switchFor(ctx, p);
  const byId = new Map(tree.map((s) => [s.id, s]));
  const scoped = cs.cuts.filter((c) => c.kind === 'scope');
  const roots = [...new Set(scoped.map((c) => { let at = byId.get(c.scope!)!; while (at.parent && byId.has(at.parent)) at = byId.get(at.parent)!; return at.id; }))];
  const mine = cs.cuts.find((c) => c.kind === 'mine')!;
  const everyone = cs.cuts.find((c) => c.kind === 'everyone')!;
  const [holding, ownsOne, seesOne] = await Promise.all([goalScopes(ctx, p, roots, year), holdsGoals(ctx, p, mine, year), holdsGoals(ctx, p, everyone, year)]);
  const out = narrowed(cs, cutsHolding(tree, cs.cuts, holding, ownsOne, seesOne), named);
  return named?.startsWith(SPACE_CUT) ? { ...out, cuts: [...out.cuts, await spaceCut(ctx, p, named.slice(SPACE_CUT.length))] } : out;
}

/** A space's cut: the goals kept in the space, for a reader who may open it. */
async function spaceCut(ctx: AppContext, p: Principal, slug: string): Promise<Cut> {
  const ws = await workspaceAt(ctx, p, slug, 'viewer');
  return { id: `${SPACE_CUT}${ws.slug}`, name: ws.name, kind: 'space', workspace: ws.id };
}

/** The switch for the caller before it knows which cuts hold goals, with the scope tree it was read from. */
async function switchFor(ctx: AppContext, p: Principal): Promise<{ cs: Cuts; tree: readonly Scope[] }> {
  const tree = await listScopes(ctx.dbRead, p.orgId, (await scopeSetting(ctx.dbRead, p.orgId)).source);
  if (!tree.length) return { cs: cutsOf([], [], []), tree };
  const [groups, stewards] = await Promise.all([
    p.teamIds.length ? ctx.dbRead.query<{ g: string }>('select external_group as g from teams where org_id = $1 and id = any($2::text[]) and external_group is not null', [p.orgId, [...p.teamIds]]) : Promise.resolve([]),
    stewardsOf(ctx.dbRead, p.orgId, tree.map((s) => s.id)),
  ]);
  const mine = new Set(groups.map((r) => r.g));
  const homes = tree.filter((s) => (s.groups ?? []).some((g) => mine.has(g))).map((s) => s.id);
  const stewarded = tree.filter((s) => isOwner(stewards.get(s.id) ?? null, p)).map((s) => s.id);
  return { cs: cutsOf(tree, homes, stewarded), tree };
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

/** A goal named as a part of another, with its share of it as the link says it. */
export interface GoalLink {
  readonly key: string;
  readonly share?: number;
}

/** A goal outside a cut, above or beside a goal in it: what any reader of that goal sees of it (VAN-2035), and nothing more. */
export interface AboveGoal {
  readonly goal: SightGoal;
  /** Its kind's address, for the kind's own words. */
  readonly kind?: string;
  /** The first goal it is part of that the reader may name. */
  readonly parent?: string;
  /** Every goal it is part of that the reader may name, each with its share of it. */
  readonly parents: readonly GoalLink[];
}

/** How much of the lines around a cut a read brings back. */
export interface PlaceReach {
  /** Every goal a goal of the cut is part of, through every parent; absent, only the line through each goal's first parent. */
  readonly every?: boolean;
  /** The goals beside the cut's goals, under each goal they are part of. */
  readonly beside?: boolean;
}

export interface PlaceGoals {
  readonly goals: readonly PlaceGoal[];
  /** The line above the cut: each goal a goal of the cut is part of, to the top. */
  readonly above: readonly AboveGoal[];
  /** The goals beside the cut's goals under the goals they are part of, when the read asked for them. */
  readonly beside: readonly AboveGoal[];
  /** How many goals the cut holds, with the filter in force; more than it shows past `PLACE_MAX`. */
  readonly total: number;
  /** Why the reader's filter was not read; the cut then shows without it. */
  readonly error?: string;
}

/** What a cut narrows a read of goals to. */
export const cutQuery = (cut: Cut, year: number): FindQuery => ({ bases: ['goal'], year, ...(cut.kind === 'mine' ? { owner: 'me' } : {}), ...(cut.scope ? { scope: cut.scope } : {}), ...(cut.workspace ? { workspaces: [cut.workspace] } : {}) });

/** A cut's goals for a year, narrowed by the reader's filter, with the line above them. */
export async function placeGoals(ctx: AppContext, p: Principal, cut: Cut, year: number, query?: string, reach: PlaceReach = {}): Promise<PlaceGoals> {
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
  // One goal under each parent reads that parent's line: goals that share a parent share its line. A parent the cut holds is read only for the goals beside.
  const readers = new Map<string, PlaceGoal>();
  for (const g of goals) for (const up of reach.every ? g.goal.parents.map((x) => x.key) : g.parent ? [g.parent] : []) if ((reach.beside || !held.has(up)) && !readers.has(up)) readers.set(up, g);
  const above = new Map<string, AboveGoal>();
  const beside = new Map<string, AboveGoal>();
  const named = (steps: readonly SightStep[]): GoalLink[] => steps.flatMap((s) => (s.goal ? [{ key: s.goal.key, ...(s.share !== undefined ? { share: s.share } : {}) }] : []));
  const climb = (steps: readonly SightStep[], depth: number): void => {
    // The line through a goal's first parent alone, unless the read asked for every line.
    for (const step of reach.every ? steps : steps.filter((s) => s.goal).slice(0, 1)) {
      if (!step.goal) continue;
      const parents = named(step.above);
      if (!held.has(step.goal.key) && !above.has(step.goal.key)) above.set(step.goal.key, { goal: step.goal, parents, ...(parents[0] ? { parent: parents[0].key } : {}) });
      if (reach.beside && depth === 0) for (const b of step.beside) if (b.goal && !held.has(b.goal.key) && !beside.has(b.goal.key)) beside.set(b.goal.key, { goal: b.goal, parent: step.goal.key, parents: [{ key: step.goal.key, ...(b.share !== undefined ? { share: b.share } : {}) }] });
      if (depth + 1 < LINE_DEPTH) climb(step.above, depth + 1);
    }
  };
  const lines = await Promise.all([...new Set(readers.values())].map(async (child) => ({ child, steps: (await sightOf(ctx, p, items.get(child.row.key)!)).above })));
  // Climbed in the order the goals came, never in the order their lines were read, so two readings stand alike.
  for (const { child, steps } of lines) climb(reach.every ? steps : steps.filter((s) => s.goal?.key === child.parent), 0);
  for (const key of above.keys()) beside.delete(key);
  const outside = [...above.keys(), ...beside.keys()];
  const kinds = outside.length ? new Map((await ctx.dbRead.query<{ key: string; address: string }>('select i.key, k.address from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.key = any($2::text[])', [p.orgId, outside])).map((r) => [r.key, r.address])) : new Map<string, string>();
  const kinded = (a: AboveGoal): AboveGoal => ({ ...a, ...(kinds.has(a.goal.key) ? { kind: kinds.get(a.goal.key)! } : {}) });
  return { goals, above: [...above.values()].map(kinded), beside: [...beside.values()].map(kinded), total: page.total, ...(error ? { error } : {}) };
}

/** The team each goal serves, by key: its scope, or its space's when it names none, by the scope's own name. A goal with neither has none. */
export async function teamsOf(ctx: AppContext, p: Principal, keys: readonly string[]): Promise<ReadonlyMap<string, { readonly id: string; readonly name: string }>> {
  if (!keys.length) return new Map();
  const [rows, tree] = await Promise.all([
    ctx.dbRead.query<{ key: string; scope: string | null }>('select i.key, coalesce(i.scope, w.scope) as scope from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.key = any($2::text[])', [p.orgId, [...keys]]),
    scopeSetting(ctx.dbRead, p.orgId).then((s) => listScopes(ctx.dbRead, p.orgId, s.source)),
  ]);
  const names = new Map(tree.map((s) => [s.id, s.name]));
  return new Map(rows.flatMap((r) => (r.scope && names.has(r.scope) ? [[r.key, { id: r.scope, name: names.get(r.scope)! }] as const] : [])));
}

/** A shape's word as a badge: its words' first letters, O for Objective and KR for Key result. */
export const shapeBadge = (word: string): string =>
  word
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase())
    .join('');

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
