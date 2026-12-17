/**
 * Where a thing stands on its way to done, as one line a person reads at a
 * glance: its state, a few words on whose move it is, and its stages in
 * order, each marked done (✓), current (●), or closed off the path (✕).
 * A list of records and work items copies the line whole, and a renderer
 * may draw its stages as a track of dots.
 */
import type { LifecycleState, StateClass } from '@vantage/model';
import type { DecisionStatus } from '../decisions/types.ts';
import type { KindDef } from './kinds.ts';

/** The classes a thing passes on its way to done, in order; parked is off the path. */
const ORDER: readonly StateClass[] = ['not-started', 'in-progress', 'done'];

export type Mark = 'done' | 'now' | 'next' | 'off';

export interface Stage {
  readonly name: string;
  readonly mark: Mark;
}

export interface Standing {
  readonly state: string;
  /** Whose move it is, or that nothing more happens: complete, an agent has it, waits on you. */
  readonly words: string;
  readonly stages: readonly Stage[];
}

/** The states an item of a kind passes on its way to done: where a new one starts, then for each later class the state a drawn move takes it to, one that needs no note first, then the first drawn. */
export function pathOf(def: Pick<KindDef, 'states' | 'moves'>): LifecycleState[] {
  const first = def.states[0];
  if (!first) return [];
  const path = [first];
  for (const next of ORDER.slice(ORDER.indexOf(first.class) + 1)) {
    const from = path.at(-1)!.id;
    const into = def.moves
      .filter((m) => m.from === from && !m.free)
      .map((m) => ({ noted: (m.needs ?? []).some((n) => n.split('|').includes('note')), at: def.states.findIndex((s) => s.id === m.to) }))
      .filter((c) => def.states[c.at]?.class === next)
      .sort((a, b) => Number(a.noted) - Number(b.noted) || a.at - b.at)[0];
    if (into) path.push(def.states[into.at]!);
  }
  return path;
}

/** Who holds an open item, as the reader hears it. */
export interface Holding {
  readonly agent: boolean;
  readonly you: boolean;
  readonly person?: string;
}

const holdWords = (h: Holding): string => (h.agent ? 'an agent has it' : h.you ? 'you have it' : h.person ? `${h.person} has it` : 'nobody has it');

/** Where an item stands: on the kind's path, its current stage named by the path while it is open, and by its own state once it is done or closed. */
export function itemStanding(def: Pick<KindDef, 'states' | 'moves'>, item: { readonly state: string; readonly class: StateClass; readonly worked: boolean }, holding: Holding): Standing {
  const cur = def.states.find((s) => s.id === item.state);
  const state = cur?.text ?? item.state;
  const path = pathOf(def);
  if (item.class === 'done') return { state, words: 'complete', stages: [...path.filter((s) => s.class !== 'done').map((s) => ({ name: s.text, mark: 'done' as const })), { name: state, mark: 'done' }] };
  if (item.class === 'parked') {
    const reached = path.filter((s) => s.class === 'not-started' || (s.class === 'in-progress' && item.worked));
    return { state, words: 'closed', stages: [...reached.map((s) => ({ name: s.text, mark: 'done' as const })), { name: state, mark: 'off' }] };
  }
  const at = path.findIndex((s) => s.class === item.class);
  const stages = path.map((s, i): Stage => ({ name: s.text, mark: i < at ? 'done' : i === at ? 'now' : 'next' }));
  return { state, words: holdWords(holding), stages: at < 0 ? [{ name: state, mark: 'now' }, ...stages] : stages };
}

const word = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Where a decision record stands: proposed, then accepted, which is its last stage; superseded, deprecated, and declined close it. `waitsOn` is who rules it, as the reader hears it; `pending` a change of an accepted record that waits on them. */
export function recordStanding(status: DecisionStatus, waitsOn: string, pending: boolean): Standing {
  const state = word(status);
  switch (status) {
    case 'proposed':
      return { state, words: `waits on ${waitsOn}`, stages: [{ name: 'Proposed', mark: 'now' }, { name: 'Accepted', mark: 'next' }] };
    case 'accepted':
      return { state, words: pending ? `a change waits on ${waitsOn}` : 'complete', stages: [{ name: 'Proposed', mark: 'done' }, { name: 'Accepted', mark: 'done' }] };
    case 'declined':
      return { state, words: 'closed', stages: [{ name: 'Proposed', mark: 'done' }, { name: state, mark: 'off' }] };
    default:
      return { state, words: 'closed, not in force', stages: [{ name: 'Proposed', mark: 'done' }, { name: 'Accepted', mark: 'done' }, { name: state, mark: 'off' }] };
  }
}

const MARKS: Readonly<Record<Mark, string>> = { done: ' ✓', now: ' ●', next: '', off: ' ✕' };

/** A standing as its one line: `Accepted, complete. Proposed ✓ → Accepted ✓`. */
export const standingText = (s: Standing): string => `${s.state}, ${s.words}. ${s.stages.map((x) => `${x.name}${MARKS[x.mark]}`).join(' → ')}`;
