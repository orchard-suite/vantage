/**
 * What lies ahead of an item once a move lands, read from its kind's own
 * lifecycle (VANR-392): the state it becomes, and whether it comes back
 * to the reader. The way on from each state is its first move to a later
 * state that does not park it. A move only people make (an approval, an
 * independent review, a move for people only) that names the reader's
 * role is where it comes back to them; a move the hub makes on proof
 * needs nobody. Two acts on one card move to different states, so their
 * lines never read the same.
 */
import { classOf, stateOf, type KindDef } from '../tracking/kinds.ts';

type Move = KindDef['moves'][number];

/** What follows the move: where it comes back to the reader and for which move, or that it ends with nothing more for them. */
export type Ahead =
  | { readonly kind: 'back'; readonly state: string; readonly label: string; readonly first: boolean }
  | { readonly kind: 'proof' }
  | { readonly kind: 'clear' };

const forPeople = (m: Move): boolean => !!(m.approval || m.independent || m.people);
const onProof = (m: Move): boolean => (m.who ?? []).length > 0 && (m.who ?? []).every((w) => w === 'proof');

/** The way on from a state: its first move to a later state that does not park the item. */
function wayOn(def: KindDef, from: string): Move | undefined {
  const at = def.states.findIndex((s) => s.id === from);
  return def.moves.find((m) => m.from === from && def.states.findIndex((s) => s.id === m.to) > at && classOf(def, m.to) !== 'parked');
}

/**
 * Walk the way on from `to`. `mine` says whether the reader plays a role a
 * move names (the item's owner, its asker).
 */
export function aheadOf(def: KindDef, to: string, mine: (role: string) => boolean): Ahead {
  let state = to;
  let proof = false;
  for (let step = 0; step < def.states.length; step++) {
    const m = wayOn(def, state);
    if (!m) break;
    if (forPeople(m) && (m.who ?? []).some(mine)) return { kind: 'back', state, label: m.label ?? `move it to ${m.to}`, first: step === 0 };
    proof ||= step === 0 && onProof(m);
    state = m.to;
    if (classOf(def, state) === 'done') break;
  }
  return proof ? { kind: 'proof' } : { kind: 'clear' };
}

/** The sentence a card shows for what lies ahead. */
export function aheadLine(def: KindDef, key: string, a: Ahead): string {
  if (a.kind === 'proof') return `Its release moves it on, on proof: nothing more comes to you.`;
  if (a.kind === 'clear') return 'Nothing more comes to you.';
  const at = stateOf(def, a.state)?.text ?? a.state;
  return a.first ? `Then ${key} waits on you, at ${at}, to ${a.label}.` : `It comes back to you at ${at}, to ${a.label}.`;
}

/** The first words of a move's line: the state the item becomes. */
export function becomes(def: KindDef, key: string, to: string): string {
  return `${key} goes to ${stateOf(def, to)?.text ?? to}.`;
}
