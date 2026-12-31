/**
 * A finished plan's review (VAN-3211): a fact beside its state, never a
 * state. The hub opens it as a plan that ran finishes; its owner ends it by
 * finishing it or skipping it. A plan brought back drops it, and its next
 * finish opens a fresh one. Nothing but its owner's turn reads it: its work
 * stays shipped, and the next plan runs as it would.
 */
export type ReviewAct = 'open' | 'finish' | 'skip';

/** What a `review` event says: the act, who took it, the items their comments became, and the records that keep the ones they made rules, by id. */
export interface ReviewEvent {
  readonly act: ReviewAct;
  readonly by?: string;
  readonly made?: readonly string[];
  readonly kept?: readonly string[];
  /** What its owner said with it, for the history. */
  readonly note?: string;
}

/** A plan's review as its row keeps it. */
export interface Review {
  /** When it opened: the hub's pass after the finish. */
  readonly at: string;
  readonly ended?: { readonly at: string; readonly by: string; readonly how: 'finished' | 'skipped'; readonly made?: readonly string[]; readonly kept?: readonly string[] };
}

/** Whether a review still waits on its owner. */
export const reviewOpen = (r: Review | null): boolean => r !== null && !r.ended;

/** The review after one event: an open one ends once. A skipped one is finished when its person sends what they wrote after all; a finished one stays. */
export function reviewAfter(before: Review | null, d: ReviewEvent, at: string): Review | null {
  if (d.act === 'open') return { at };
  if (!before || !d.by || (before.ended && !(d.act === 'finish' && before.ended.how === 'skipped'))) return before;
  return { ...before, ended: { at, by: d.by, how: d.act === 'finish' ? 'finished' : 'skipped', ...(d.made?.length ? { made: d.made } : {}), ...(d.kept?.length ? { kept: d.kept } : {}) } };
}
