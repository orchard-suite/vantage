/**
 * The steps a ticket follows (VAN-3223): which list of its desk's Playbook
 * fits it, and the steps of it that are done. Picking a list and ticking a
 * step are events, and the one fold keeps them with the words a step had
 * then, so a list that changes later takes nothing away from what was done.
 */
import type { ItemEvent, ItemState } from './state.ts';

/** A step someone did. */
export interface StepDone {
  readonly play: string;
  readonly step: string;
  /** The step as it read when it was done. */
  readonly text: string;
  readonly at: string;
  readonly by: string | null;
  /** What they wrote down, such as what the customer said. */
  readonly said?: string;
}

/** The list a ticket follows, and every step done on it. */
export interface TicketPlay {
  readonly id: string;
  readonly title: string;
  readonly done: readonly StepDone[];
}

export interface PlayEvent {
  readonly type: 'play';
  readonly play: { readonly id: string; readonly title: string };
  /** The step ticked; none when the list itself was picked. */
  readonly step?: { readonly id: string; readonly text: string };
  /** The tick was taken back. */
  readonly off?: true;
  readonly said?: string;
}

/** The steps after an event. Another desk has lists of its own, so a ticket sent there starts with none. */
export function playAfter(before: ItemState, e: ItemEvent): { readonly play: TicketPlay | null } {
  const d = e.data;
  if (d.type === 'rekinded' && d.workspaceId !== undefined) return { play: null };
  if (d.type !== 'play') return { play: before.play };
  const { step } = d;
  const done = before.play?.done ?? [];
  const rest = step ? done.filter((x) => x.play !== d.play.id || x.step !== step.id) : done;
  return { play: { ...d.play, done: step && !d.off ? [...rest, { play: d.play.id, step: step.id, text: step.text, at: e.at, by: e.actorId ?? null, ...(d.said ? { said: d.said } : {}) }] : rest } };
}

/** What someone did with a ticket's steps, as its history says it. */
export const playText = (d: PlayEvent): string => (d.step ? `${d.off ? 'took back' : 'did'} "${d.step.text}"${d.said && !d.off ? `: ${d.said}` : ''}` : `follows the steps for "${d.play.title}"`);
