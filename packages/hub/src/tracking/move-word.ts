/**
 * The state an agent's word for a move means. An agent that never read an
 * item's lifecycle names the move it wants in its own word: the move's label
 * (`start`), the state's text (`In progress`), or the kind of state
 * (`doing`). Where exactly one move open to the caller fits, that is the
 * move; where none or two fit, the word stays as sent and the gate refuses
 * it with the moves open instead. A word never reaches a state the caller
 * could not move to by its id.
 */
import { classOf, stateOf, type KindDef } from './kinds.ts';
import { openMoves, type Caller, type Members } from './gate.ts';
import type { ItemState } from './state.ts';

/** Words agents send for a kind of state. */
const CLASS_WORDS: Readonly<Record<string, string>> = {
  start: 'in-progress',
  started: 'in-progress',
  doing: 'in-progress',
  'in-progress': 'in-progress',
  active: 'in-progress',
  working: 'in-progress',
  wip: 'in-progress',
  finish: 'done',
  finished: 'done',
  complete: 'done',
  completed: 'done',
  closed: 'done',
};

const norm = (s: string): string => s.trim().toLowerCase().replace(/[\s_]+/g, '-');

/** The state id a move's word names, or the word itself when it is a state or no one open move fits. */
export function meantState(def: KindDef, item: ItemState, caller: Caller, members: Members, word: string): string {
  if (stateOf(def, word)) return word;
  const w = norm(word);
  const open = openMoves(def, item, caller, members);
  const fits = [(o: (typeof open)[number]) => norm(o.label) === w, (o: (typeof open)[number]) => norm(o.toText) === w, (o: (typeof open)[number]) => CLASS_WORDS[w] !== undefined && classOf(def, o.to) === CLASS_WORDS[w]];
  for (const fit of fits) {
    const to = [...new Set(open.filter(fit).map((o) => o.to))];
    if (to.length) return to.length === 1 ? to[0]! : word;
  }
  return word;
}
