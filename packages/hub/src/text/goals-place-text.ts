/**
 * The Goals place in text (VAN-5054), at the address `goals`: the goals
 * the page at /goals shows, cut by the same switch. `goals` is the cut the
 * place opens on for the caller, `goals/mine` their own, `goals/<scope>`
 * a scope of their chain with every scope under it, `goals/everyone`
 * every goal they may see; `#<year>` names a year. Each goal is a line
 * under the goal it is part of, with its kind's word for its shape; a
 * goal that is part of nothing is listed apart.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { dayOf } from '../day.ts';
import { goalText } from '../tracking/goal.ts';
import { cutNamed, cutsFor, placeGoals, shapeWord, standsApart, wordOf, type AboveGoal, type Cut } from '../tracking/goals-place.ts';
import { paceText } from '../tracking/goal-pace.ts';
import { sightParts } from './goal-text.ts';
import { kindNamed, type KindDef } from '../tracking/kinds.ts';

/** The place's address for a cut and a year. */
export const goalsAddress = (cut?: string, year?: number): string => `goals${cut ? `/${cut}` : ''}${year !== undefined ? `#${year}` : ''}`;

const cutText = (c: Cut): string => `${goalsAddress(c.id)} ${c.name}${c.level ? `, the ${c.level}` : ''}`;

/** The year a part names, or this year; any other part is refused with the ones the place has. */
function yearOf(part: string | undefined): number {
  if (part === undefined) return Number(dayOf().slice(0, 4));
  if (!/^\d{4}$/.test(part)) throw badRequest(`goals has one part, a year: ${goalsAddress(undefined, Number(dayOf().slice(0, 4)))}; a goal's own parts are read at its key, such as <key>#line`);
  return Number(part);
}

/** One row of the outline: a goal of the cut, or a goal above it on a line. */
interface Node {
  readonly key: string;
  readonly parent?: string;
  readonly weight: number;
  readonly apart: boolean;
  readonly text: string;
}

/** A goal above the cut, in one line: the little any reader of a goal under it sees (VAN-2035). */
function aboveText(a: AboveGoal, def: KindDef | undefined): string {
  const g = a.goal;
  return `${g.key}  ${wordOf('parent', def)}  ${g.state}  ${g.title}  (above this cut${g.closed ? '; you may not open it' : ''})${g.owner ? `  owner ${g.owner}` : ''}  in ${g.workspace}  ${sightParts(g)}${g.pace !== undefined ? `, ${paceText(g.pace, g.behind === true)}` : ''}`;
}

const heaviest = (a: Node, b: Node): number => b.weight - a.weight || a.key.localeCompare(b.key, undefined, { numeric: true });

/** The lines of a cut's goals for a year: the head, the switch, each line of goals from the goal at its top, then the goals that are part of nothing. */
export async function goalsPlaceLines(ctx: AppContext, p: Principal, cutId: string | undefined, part: string | undefined): Promise<string[]> {
  const year = yearOf(part);
  const cs = await cutsFor(ctx, p, year, cutId);
  const cut = cutNamed(cs, cutId);
  const read = await placeGoals(ctx, p, cut, year);
  const defs = new Map<string, KindDef | undefined>();
  for (const address of new Set([...read.goals.map((g) => g.row.kind), ...read.above.flatMap((a) => (a.kind ? [a.kind] : []))])) defs.set(address, (await kindNamed(ctx.dbRead, p.orgId, address))?.definition);
  const nodes: Node[] = [
    ...read.above.map((a): Node => ({ key: a.goal.key, ...(a.parent ? { parent: a.parent } : {}), weight: Infinity, apart: false, text: aboveText(a, a.kind ? defs.get(a.kind) : undefined) })),
    ...read.goals.map((g): Node => ({
      key: g.row.key,
      ...(g.parent ? { parent: g.parent } : {}),
      weight: Number(g.row.labels['weight'] ?? -1),
      apart: standsApart(g.goal),
      text: `${g.row.key}  ${shapeWord(g.goal, defs.get(g.row.kind))}  ${g.row.state}  ${g.row.title}${g.row.owner ? `  owner ${g.row.owner}` : ''}  in ${g.row.workspace}  ${goalText(g.goal, true)}`,
    })),
  ];
  const held = new Set(nodes.map((n) => n.key));
  const under = new Map<string, Node[]>();
  for (const n of nodes) {
    const up = n.parent && held.has(n.parent) && n.parent !== n.key ? n.parent : '';
    under.set(up, [...(under.get(up) ?? []), n]);
  }
  const seen = new Set<string>();
  const line = (n: Node, depth: number): string[] => {
    if (seen.has(n.key)) return [];
    seen.add(n.key);
    return [`${'  '.repeat(depth + 1)}${n.text}`, ...(under.get(n.key) ?? []).sort(heaviest).flatMap((c) => line(c, depth + 1))];
  };
  const tops = (under.get('') ?? []).sort(heaviest);
  const lines = tops.filter((n) => !n.apart).flatMap((n) => line(n, 0));
  const apart = tops.filter((n) => n.apart);
  const shown = read.goals.length;
  const where = cut.kind === 'mine' ? 'yours' : cut.kind === 'scope' ? `in ${cut.name} and the scopes under it` : 'every goal you may see';
  return [
    `goals for ${year}, ${where} (${goalsAddress(cut.id)}): ${read.total}`,
    `cuts: ${cs.cuts.map(cutText).join('; ')}`,
    ...lines,
    ...(apart.length ? [`part of nothing (${apart.length}): no goal above them and none under them`, ...apart.flatMap((n) => line(n, 0))] : []),
    ...(read.total > shown ? [`${read.total - shown} more not shown; narrow them with the item query: vantage_outline "?base: goal${cut.kind === 'mine' ? ' owner: me' : cut.scope ? ` scope: ${cut.scope}` : ''} label: year=${year}"`] : []),
    `read one: vantage_read <key>; its line of sight <key>#line. Another year: ${goalsAddress(cut.id, year + 1)}`,
  ];
}

export const goalsPlaceText = async (ctx: AppContext, p: Principal, cut: string | undefined, part: string | undefined): Promise<string> => (await goalsPlaceLines(ctx, p, cut, part)).join('\n');
