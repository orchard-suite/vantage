/**
 * A cut of the Goals place as the tree the layout engine draws (VAN-5054):
 * the cut's goals, the goals above them on every line, and, for a person's
 * own goals, the goals beside them. A goal outside the cut is drawn quiet,
 * with the little any reader of a goal under it sees (VAN-2035). Each goal
 * names every goal it is part of with its share, so a branch is as wide as
 * its share and a goal with several parents is drawn once.
 */
import type { GoalNode, GoalTreeData } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { normalAddress } from '../auth/address.ts';
import { displayNames } from '../auth/people.ts';
import { cutNamed, cutsFor, placeGoals, standsApart, type AboveGoal, type Cut, type GoalLink, type PlaceGoal, type PlaceGoals } from './goals-place.ts';

const urlOf = (workspace: string, key: string): string => `/w/${encodeURIComponent(workspace)}/work/${encodeURIComponent(key)}`;

/** A link's share is said in hundredths; the tree draws it as a part of the whole. */
const linked = (parents: readonly GoalLink[]): GoalNode['parents'] => parents.map((p) => ({ key: p.key, ...(p.share !== undefined ? { share: p.share / 100 } : {}) }));

function inCut(g: PlaceGoal): GoalNode {
  const { row, goal } = g;
  return {
    key: row.key,
    title: row.title,
    url: urlOf(row.workspace, row.key),
    ...(row.owner ? { owner: row.owner } : {}),
    ...(goal.attributed !== undefined ? { attributed: goal.attributed } : {}),
    attested: goal.attested,
    ...(goal.pace !== undefined ? { pace: goal.pace } : {}),
    ...(goal.behind ? { behind: true } : {}),
    ...(goal.confidence ? { confidence: goal.confidence.level } : {}),
    ...(standsApart(goal) ? { apart: true } : {}),
    parents: linked(goal.parents),
  };
}

function outside(a: AboveGoal): GoalNode {
  const g = a.goal;
  return {
    key: g.key,
    title: g.title,
    ...(g.closed ? {} : { url: urlOf(g.workspace, g.key) }),
    ...(g.owner ? { owner: g.owner } : {}),
    ...(g.attributed !== undefined ? { attributed: g.attributed } : {}),
    attested: g.attested,
    ...(g.pace !== undefined ? { pace: g.pace } : {}),
    ...(g.behind ? { behind: true } : {}),
    quiet: true,
    parents: linked(a.parents),
  };
}

/** The tree of a read: the goals above first, so a line starts at its top; under each goal, the cut's own goals before the ones beside them. */
export function goalTree(read: Pick<PlaceGoals, 'goals' | 'above' | 'beside'>): GoalTreeData {
  return { goals: [...read.above.map(outside), ...read.goals.map(inCut), ...read.beside.map(outside)] };
}

/** The tree with each owner as the name they go by: a picture is for people, and a name fits where an address is cut short. */
export function namedTree(data: GoalTreeData, known: ReadonlyMap<string, string>): GoalTreeData {
  const name = (owner: string): string => known.get(normalAddress(owner) ?? '') ?? owner.replace(/^person:/i, '').split('@')[0]!;
  return { goals: data.goals.map((g) => (g.owner ? { ...g, owner: name(g.owner) } : g)) };
}

/** How much of the lines around a cut its picture draws: every line above it, and for a person's own goals the goals beside them. */
export const pictureReach = (cut: Cut): { every: true; beside: boolean } => ({ every: true, beside: cut.kind === 'mine' });

const byKey = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true });
/** Heaviest first by its owner's review weight, then by key: the order goals stand in under the goal they are part of. */
export const heaviestFirst = (a: PlaceGoal, b: PlaceGoal): number => Number(b.row.labels['weight'] ?? -1) - Number(a.row.labels['weight'] ?? -1) || byKey(a.row.key, b.row.key);

/** What names one picture: a cut, a year, and a filter; what is absent is the place's own choice. */
export interface TreeAsk {
  readonly cut?: string | undefined;
  readonly year?: number | undefined;
  readonly query?: string | undefined;
}

/** The tree of a cut the caller names, or the one the place opens on for them, for a year, narrowed by a filter, its owners by name. */
export async function goalTreeFor(ctx: AppContext, p: Principal, ask: TreeAsk): Promise<{ cut: Cut; year: number; data: GoalTreeData; total: number }> {
  const year = ask.year ?? Number(dayOf().slice(0, 4));
  const cut = cutNamed(await cutsFor(ctx, p, year, ask.cut), ask.cut);
  const [read, known] = await Promise.all([placeGoals(ctx, p, cut, year, ask.query, pictureReach(cut)), displayNames(ctx.dbRead, p.orgId)]);
  return { cut, year, data: namedTree(goalTree({ ...read, goals: [...read.goals].sort(heaviestFirst), above: [...read.above].sort((a, b) => byKey(a.goal.key, b.goal.key)) }), known), total: read.total };
}
