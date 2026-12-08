// upstream: t3code thread.find@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * Find in a conversation, from T3's thread find: stepping through the
 * matches, the count the bar shows, and what its live region says. T3 asks
 * its server for the matches across a thread's whole history; Sprout's
 * client holds the whole conversation, so the matches are the ones drawn.
 */

/** One match: the row it is in, and which of that row's matches it is. */
export interface ThreadFindMatch {
  readonly rowId: string;
  readonly occurrence: number;
}

function clampThreadFindIndex(index: number, total: number): number {
  if (total <= 0 || !Number.isFinite(index) || index < 0) return 0;
  return Math.min(Math.trunc(index), total - 1);
}

export function stepThreadFindIndex(index: number, total: number, delta: number): number {
  if (total <= 0) return 0;
  const clamped = clampThreadFindIndex(index, total);
  return (((clamped + delta) % total) + total) % total;
}

export function formatThreadFindCount(index: number, total: number): string {
  return total <= 0 ? '0/0' : `${clampThreadFindIndex(index, total) + 1}/${total}`;
}

export interface ThreadFindAnnouncement {
  readonly navigationId: number;
  readonly text: string;
  /** The label shows the outcome of `navigationId`: a count, a search or a failure. */
  readonly settled: boolean;
  /** A failure: spoken, but a later count for the same navigation is too. */
  readonly provisional: boolean;
}

/**
 * What the find counter's live region says: the settled outcome of each
 * search or step, once. Refreshes while an answer streams keep the
 * navigation, so they stay silent.
 */
export function nextThreadFindAnnouncement(previous: ThreadFindAnnouncement | null, next: ThreadFindAnnouncement): ThreadFindAnnouncement {
  if (!next.settled) return previous ?? { ...next, text: '' };
  if (previous?.navigationId !== next.navigationId) return next;
  if (previous.settled && !previous.provisional) return previous;
  return previous.text === next.text ? previous : next;
}
