/**
 * A tracker's workflow lands on the nearest shipped base (VAN-3179 point 4).
 * Each status whose name is a state of the base takes that state, with the
 * base's id, name, and class, so the kind reads as its difference from the
 * base: the statuses the base has no place for, and the base's states the
 * workflow leaves out. A class the mapping chose stands. The nearest base
 * is the work base (VAN-3154 point 1) that keeps the most statuses as its
 * own, and a service desk's kind lands on the request base alone (VAN-3155
 * point 18); a binding base never fits, since a tracker's moves do not keep its
 * gates. A workflow that is the base as it
 * stands draws no lifecycle of its own.
 */
import { createHash } from 'node:crypto';
import type { BaseKind, LifecycleMove, LifecycleState } from '@vantage/model';
import { kindDiff, type KindDiff } from '../setup/kind-diff.ts';
import { shippedDef, type KindDef } from '../tracking/kinds.ts';
import { drawnMoves } from '../tracking/proof-shows.ts';
import { stateIdOf } from './mirror-ids.ts';
import { laidOver, type Asks } from './mirror-asks.ts';
import { moveMarks } from './mirror-moves.ts';
import type { Workflow } from './mirror-workflow.ts';

/** The shipped bases a team's work lands on, nearest first when two fit as well. */
export const WORK_BASES: readonly BaseKind[] = ['people-work', 'agentic-work'];

/** A name as a match reads it: its id with the dashes gone and one spelling of cancel. */
const said = (name: string): string => stateIdOf(name).replace(/-/g, '').replace('cancelled', 'canceled');

/** The workflow on one base: its states with the base's where a name matches, how many matched, and its difference. */
export interface Landing {
  readonly base: BaseKind;
  readonly states: readonly LifecycleState[];
  /** The workflow's moves between those states; absent where every move is open to any member. */
  readonly moves?: readonly LifecycleMove[] | undefined;
  /** Each state of the workflow, by the id it had, to the id it takes on the base. */
  readonly idOf: ReadonlyMap<string, string>;
  readonly matched: number;
  readonly diff: KindDiff;
}

/** Whether the workflow on its base differs from it in no state, name, class, or move. */
export function isBase(l: Landing): boolean {
  const def = shippedDef(l.base);
  return !l.moves && !l.diff.added.length && !l.diff.renamed.length && !l.diff.left.length && l.states.every((s) => def.states.find((b) => b.id === s.id)?.class === s.class);
}

/** The workflow laid on one base; `chose` names the statuses whose class the mapping chose, by the workflow's state id. */
function landOn(base: BaseKind, def: KindDef, w: Workflow, chose: ReadonlySet<string>): Landing {
  const free = new Map(def.states.map((s) => [said(s.id), s]));
  for (const s of def.states) free.set(said(s.text), s);
  const taken = new Set<string>();
  const idOf = new Map<string, string>();
  const states: LifecycleState[] = [];
  let matched = 0;
  for (const s of w.states) {
    const b = free.get(said(s.text));
    if (b && !taken.has(b.id) && !w.states.some((o) => o !== s && o.id === b.id)) {
      taken.add(b.id);
      matched++;
      idOf.set(s.id, b.id);
      states.push({ ...s, id: b.id, text: b.text, class: chose.has(s.id) ? s.class : b.class });
    } else {
      idOf.set(s.id, s.id);
      states.push(s);
    }
  }
  const moves = w.moves?.map((m) => ({ ...m, from: idOf.get(m.from) ?? m.from, to: idOf.get(m.to) ?? m.to }));
  // A kind that draws every move free narrows none of the base's.
  return { base, states, moves, idOf, matched, diff: kindDiff(def, { states, moves: moves ?? drawnMoves(def), labels: def.labels }) };
}

/** The base a service desk's kind lands on. */
export const DESK_BASES: readonly BaseKind[] = ['request'];

/**
 * The workflow on the nearest of the bases, a team's work bases unless it is a desk's: the one that keeps the most of
 * its statuses as its own states, then leaves out the fewest of its own.
 */
export function nearestBase(w: Workflow, chose: ReadonlySet<string>, bases: readonly BaseKind[] = WORK_BASES): Landing {
  let best: Landing | undefined;
  for (const base of bases) {
    const def = shippedDef(base);
    if (def.binding) continue;
    const l = landOn(base, def, w, chose);
    if (!best || l.matched > best.matched || (l.matched === best.matched && l.diff.left.length < best.diff.left.length)) best = l;
  }
  if (!best) throw new Error(`no work base fits a tracker's workflow: ${bases.join(', ')}`);
  return best;
}

/**
 * The workflow with its states as they land on the base, and the mapping's
 * ids moved with them. `had` is the lifecycle the kind drew itself before:
 * what an owner added to one of its states (a limit, a page) or its moves (an
 * approval, a need) stays. `wrote` is what the mirror itself put on those
 * moves, by `from>to`, so a rule the tracker drops goes; the answer says
 * what it puts there now.
 */
export function onBase(w: Workflow, l: Landing, had?: Pick<KindDef, 'states' | 'moves' | 'drawn'>, wrote: Readonly<Record<string, Asks>> = {}): Workflow & { readonly wrote: Readonly<Record<string, Asks>> } {
  const to = (id: string): string => l.idOf.get(id) ?? id;
  const kept = new Map((had?.states ?? []).map((s) => [s.id, s]));
  const states = l.states.map((s) => ({ ...(kept.get(s.id) ?? {}), ...s }));
  const stateOf = new Map([...w.stateOf].map(([status, id]) => [status, to(id)]));
  const mapped = Object.fromEntries(Object.entries(w.mapped).map(([name, id]) => [name, id === null ? null : to(id)]));
  const drawn = new Map((had ? drawnMoves(had) : []).filter((m) => !m.free).map((m) => [`${m.from}>${m.to}`, m]));
  const laid = l.moves?.map((m) => laidOver(m, drawn.get(`${m.from}>${m.to}`), wrote[`${m.from}>${m.to}`]));
  const mine = Object.fromEntries((laid ?? []).flatMap((x) => (Object.keys(x.wrote).length ? [[`${x.move.from}>${x.move.to}`, x.wrote]] : [])));
  return { states, stateOf, mapped, chosen: new Set([...w.chosen].map(to)), ...(laid ? { moves: laid.map((x) => x.move), roles: w.roles ?? {} } : {}), wrote: mine };
}

/** What a workflow is, for telling two projects' apart: its base, its states, each by id, name, and class, and its moves where not every one is open to any member. */
export function flowSignature(base: string, states: readonly Pick<LifecycleState, 'id' | 'text' | 'class'>[], moves?: readonly LifecycleMove[]): string {
  return JSON.stringify([base, states.map((s) => [s.id, s.text, s.class]), ...(moves ? [moveMarks(moves)] : [])]);
}

/** The slug of the kind that holds a workflow several projects share: the same workflow always names the same kind. */
export function sharedSlug(signature: string): string {
  return `tracker-flow-${createHash('sha256').update(signature).digest('hex').slice(0, 10)}`;
}
