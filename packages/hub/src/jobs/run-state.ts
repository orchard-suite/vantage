/**
 * How a job's run stands, from the one word its runtime or the hub gave
 * it: the catalog's state for a run the runtime took, or the hub's own
 * `sent` for a fire the runtime has not answered, or `held` or `refused`
 * for one it never got. A held or refused fire is never sent later, so it
 * has ended without running. Every page and pass that reads a run's state
 * reads it here, so no ended run reads as still going on.
 */

/** Where a run stands: waiting its turn, at work, or ended one of five ways. */
export type RunStand = 'waiting' | 'working' | 'done' | 'failed' | 'withdrawn' | 'held' | 'refused';

// The runtime's own words beside the catalog's general ones. A run that ended
// needing a person (filed, waiting, quarantined, stalled) did not finish its job, so it reads failed.
const DONE = new Set(['done', 'succeeded', 'completed', 'accepted', 'answered', 'landed', 'released']);
const FAILED = new Set(['failed', 'error', 'stalled', 'filed', 'waiting', 'quarantined']);
const WITHDRAWN = new Set(['withdrawn', 'declined', 'cancelled']);
const WAITING = new Set(['sent', 'queued', 'holding', 'awaiting_plan', 'awaiting_review', 'awaiting_acceptance']);

/** The stand of a state word. A word the list does not know is a run at work. */
export function runStand(state: string): RunStand {
  const s = state.toLowerCase();
  if (s === 'held') return 'held';
  if (s === 'refused') return 'refused';
  if (DONE.has(s)) return 'done';
  if (FAILED.has(s)) return 'failed';
  if (WITHDRAWN.has(s)) return 'withdrawn';
  if (WAITING.has(s)) return 'waiting';
  return 'working';
}

/** Whether a run in this stand has ended. */
export const ended = (s: RunStand): boolean => s !== 'waiting' && s !== 'working';

/** Whether a run in this stand ended without ever running. */
export const unrun = (s: RunStand): boolean => s === 'held' || s === 'refused';

/** A stand as a person reads it, with the tone its pill takes. */
export const STAND_WORD: Readonly<Record<RunStand, { readonly word: string; readonly tone: 'ok' | 'bad' | 'warn' | 'info' | '' }>> = {
  waiting: { word: 'Waiting', tone: '' },
  working: { word: 'Working', tone: 'info' },
  done: { word: 'Done', tone: 'ok' },
  failed: { word: 'Failed', tone: 'bad' },
  withdrawn: { word: 'Withdrawn', tone: '' },
  held: { word: 'Held back', tone: 'warn' },
  refused: { word: 'Not run', tone: 'bad' },
};
