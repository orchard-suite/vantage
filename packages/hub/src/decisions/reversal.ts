/**
 * What may make a new record out of a change (VAN-3087). A decision is
 * changed in place unless its direction is abandoned outright, a 180, so
 * a successor names the words of the old Decision it abandons, and one
 * that mostly restates the old Decision is the same decision changed. No
 * record amends another: a change to a decision is a change to its own
 * record. The hub cannot tell a 180 by meaning; it holds the writer to
 * naming one, and refuses what is plainly a restatement.
 */
import { badRequest } from '../http.ts';
import { refOf, type PlacedRow } from './repo.ts';

/** The share of a successor's sentences found word for word in the old Decision at which it is a restatement. */
const RESTATED = 0.5;
/** A sentence shorter than this says too little to count as restated. */
const SENTENCE_MIN = 25;

const plain = (s: string): string => s.replace(/[*_`>#]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const sentences = (s: string): string[] => plain(s).split(/(?<=[.!?:;])\s+|\s*\n\s*|\s+-\s+|^\d+\.\s+/).map((x) => x.replace(/^(\d+\.|-)\s*/, '').trim()).filter((x) => x.length >= SENTENCE_MIN);

const WHY = 'A decision changes in place unless its direction is abandoned outright, a 180 (VAN-3087)';

/** Refuses a successor of `old` that names no reversal, quotes words the old Decision does not hold, or mostly restates it. */
export function checkReversal(old: Pick<PlacedRow, 'prefix' | 'number' | 'decision'>, decision: string, reverses: string | undefined): void {
  const ref = refOf(old);
  const change = `change ${ref} itself with vantage_patch, or fold a record that restates it into it with vantage_decision_fold`;
  if (!reverses?.trim()) throw badRequest(`${WHY}. Name what ${ref} decided that the new record abandons: reverses: the words of ${ref}'s Decision, as they stand. A smaller change is not a new record: ${change}`);
  if (!plain(old.decision).includes(plain(reverses))) throw badRequest(`reverses quotes words ${ref}'s Decision does not hold. Quote the passage it abandons exactly as vantage_read ${ref}#decision shows it`);
  const mine = sentences(decision);
  const theirs = plain(old.decision);
  const kept = mine.filter((x) => theirs.includes(x));
  if (mine.length && kept.length >= 2 && kept.length / mine.length >= RESTATED) throw badRequest(`${WHY}. The new record restates ${kept.length} of its ${mine.length} sentences from ${ref}'s Decision, so it is ${ref} changed, not reversed: ${change}`);
}

/** Refuses a write that makes a record amend another: the change belongs on that record. */
export function refuseAmends(added: readonly string[]): void {
  if (added.length) throw badRequest(`${WHY}. A record never amends another: change ${added.join(', ')} itself with vantage_patch, or fold this record into it with vantage_decision_fold`);
}
