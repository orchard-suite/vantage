/**
 * Where a kind sorts what arrives (VAN-3071, VAN-3029): its inbox, the
 * items that wait on triage, and which moves are triage itself.
 */
import { classOf, rootOf, stateOf, type KindDef } from './kinds.ts';

/**
 * Whether a state is the kind's inbox (VAN-3071): the start state, not
 * started, with a move on to another state that is not started yet, so
 * what arrives there is sorted before anyone plans or builds it.
 */
export function isInbox(def: KindDef, state: string): boolean {
  const start = def.states[0];
  // Setting work aside on the shelf sorts nothing: a move to an aside state never makes a start state an inbox.
  return start?.id === state && start.class === 'not-started' && def.moves.some((m) => m.from === state && classOf(def, m.to) === 'not-started' && !stateOf(def, m.to)?.aside);
}

/**
 * Whether an item waits on triage: it sits in its kind's start state, not
 * started, and moving it on is the triage act (VAN-3029, VAN-3071). A kind
 * that marks its triage `job: triage` says where the agent sits itself
 * (VAN-3134): its start state is a person's to work, and never this.
 */
export function awaitsTriage(def: KindDef, state: string): boolean {
  if (def.moves.some((m) => m.job) || def.states.some((s) => s.job)) return false;
  const start = def.states[0];
  return start?.id === state && start.class === 'not-started' && (rootOf(def) === 'request' || isInbox(def, state));
}

/** Moves in the order a person meets them: a move on leads, and a move that parks the item (a duplicate, a decline) follows. */
export function movesOnFirst<M extends { readonly to: string }>(def: KindDef, moves: readonly M[]): M[] {
  const parks = (m: M): number => (classOf(def, m.to) === 'parked' ? 1 : 0);
  return [...moves].sort((a, b) => parks(a) - parks(b));
}

/** Whether a move is triage itself: out of the triage state, into work not yet parked or done. */
export function isTriageMove(def: KindDef, move: { readonly from: string; readonly to: string }): boolean {
  const to = classOf(def, move.to);
  return awaitsTriage(def, move.from) && (to === 'not-started' || to === 'in-progress');
}
