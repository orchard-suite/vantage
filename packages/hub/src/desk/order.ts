/**
 * The order of the reader's asks (VAN-5024), pure so the Inbox and Today
 * share it and the page in the browser can import it.
 */
import type { DeskRow } from './queue.ts';

/** Newest first; a day without a time reads as its start. */
export const byAge = (a: Pick<DeskRow, 'at'>, b: Pick<DeskRow, 'at'>): number => Date.parse(b.at) - Date.parse(a.at);

/** The day a row's nearest milestone is due, or one after every day when it has none. */
const dueDay = (r: DeskRow): string => r.weight.milestone?.date ?? '9999-12-31';

/**
 * Where a row stands in the work (VAN-5024): 0 when another system waits
 * on it (an approval from elsewhere, a connector or publication held at the
 * gate), 1 when it holds work already under way (an agent's question, or an
 * item in progress), 3 when acting on it starts new work (a move on an item
 * not yet started), and 2 for the rest. Work in flight is finished before
 * new work starts.
 */
export function standOf(r: Pick<DeskRow, 'form' | 'agent' | 'class'>): 0 | 1 | 2 | 3 {
  if (r.form === 'approval' || r.form === 'gate') return 0;
  if (r.agent || r.class === 'in-progress') return 1;
  if (r.form === 'move' && r.class === 'not-started') return 3;
  return 2;
}

/** 0 for a row that holds work up: a ruling the approvals wait on (VAN-0025), or a proposal that says what stays stuck until it is accepted. */
const rulesFirst = (r: Pick<DeskRow, 'holds' | 'holdsUp'>): 0 | 1 => (r.holds?.length || r.holdsUp ? 0 : 1);

/** 0 for an ask in the Approve lane, which leads every other (VAN-5024): a person keeps approvals at zero. */
const approveFirst = (r: Pick<DeskRow, 'lane'>): 0 | 1 => (r.lane === 'approve' ? 0 : 1);

/**
 * The order of the asks, on Today and inside each Inbox lane: a ruling
 * that holds work up first, then every approval, then where each stands in the work, then the row that
 * moves the most work, then the nearest milestone, then the one that has
 * waited longest. Inside one lane the first step is the same for every row.
 */
export function byWeight(a: DeskRow, b: DeskRow): number {
  return rulesFirst(a) - rulesFirst(b) || approveFirst(a) - approveFirst(b) || standOf(a) - standOf(b) || b.weight.score - a.weight.score || dueDay(a).localeCompare(dueDay(b)) || byAge(b, a);
}
