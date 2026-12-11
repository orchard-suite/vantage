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
 * The order inside a lane: an approval another system waits on, and a
 * connector or publication held at the gate, first, then the row that
 * moves the most work, then the nearest milestone, then the one that has
 * waited longest.
 */
export function byWeight(a: DeskRow, b: DeskRow): number {
  const elsewhere = (r: DeskRow): number => (r.form === 'approval' || r.form === 'gate' ? 0 : 1);
  return elsewhere(a) - elsewhere(b) || b.weight.score - a.weight.score || dueDay(a).localeCompare(dueDay(b)) || byAge(b, a);
}
