/** What every roadmap look shares: dates as days, text cut to fit, and how an item reads at a glance. */
import { RULES } from '../style.ts';
import { textWidth, type FontWeight } from '../text/measure.ts';
import type { RoadmapData, RoadmapItem, Tone } from './types.ts';

const MS_PER_DAY = 86_400_000;
/** The days of a week. */
export const WEEK = 7;

/** Days since 1970 of an ISO day or time, in UTC. */
export function dayNumber(day: string): number {
  return Math.floor(Date.parse(day.slice(0, 10)) / MS_PER_DAY);
}

/** The ISO day a day number names. */
export function dayText(n: number): string {
  return new Date(n * MS_PER_DAY).toISOString().slice(0, 10);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** A day as people read it on a card: Nov 30. */
export function shortDay(day: string): string {
  const d = new Date(Date.parse(day));
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** The same day, with its year when that is not `today`'s: a past scrolled far enough back meets the same month twice. */
export const dayIn = (day: string, today: string): string => (day.slice(0, 4) === today.slice(0, 4) ? shortDay(day) : `${shortDay(day)}, ${day.slice(0, 4)}`);

/** The text cut with an ellipsis so it fits the width at this size and weight. */
export function fit(text: string, size: number, weight: FontWeight, width: number): string {
  if (textWidth(text, size, weight) <= width) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (textWidth(`${text.slice(0, mid).trimEnd()}…`, size, weight) <= width) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo).trimEnd()}…`;
}

export const isOpen = (i: Pick<RoadmapItem, 'class'>): boolean => i.class === 'not-started' || i.class === 'in-progress';

/** Days since the item's newest proof, or since it began when it has none yet. */
export function quietFor(i: RoadmapItem, today: string): number | undefined {
  const last = i.proofAt ?? i.began;
  return last === undefined ? undefined : dayNumber(today) - dayNumber(last);
}

/** Whether an open item has gone quiet: work under way, or in the first lane, with no proof for a while. */
export function isQuiet(i: RoadmapItem, data: RoadmapData): boolean {
  if (!isOpen(i)) return false;
  const first = data.lanes[0]?.id;
  if (i.class !== 'in-progress' && i.lane !== first) return false;
  const q = quietFor(i, data.today);
  return q !== undefined && q >= RULES.roadmap.quietDays;
}

/** Whether its forecast passes the day it was promised. */
export const isLate = (i: RoadmapItem): boolean => i.promised !== undefined && i.forecast !== undefined && i.forecast.p85 > i.promised;

/** How an item is tinted: a warning first, else its class. */
export function toneOf(i: RoadmapItem, data: RoadmapData): Tone {
  if (isOpen(i) && isLate(i)) return 'late';
  if (i.asking) return 'asking';
  if (isQuiet(i, data)) return 'quiet';
  return i.class;
}

/** How sure a finished item is, in words (VAN-3079). */
export const ENDED_WORDS: Readonly<Record<NonNullable<RoadmapItem['endedBy']>, string>> = { proof: 'proven', ticket: 'closed in its tracker', approved: 'approved', attested: 'attested' };

/** The age of its proof in words: proof today, proof 3d, quiet 9d, not started; for a finished item, how sure it is: proven, approved, attested, awaits proof. */
export function proofWords(i: RoadmapItem, data: RoadmapData): string {
  if (i.ended) return i.awaitsProof ? `${ENDED_WORDS[i.endedBy ?? 'proof']}, awaits proof` : ENDED_WORDS[i.endedBy ?? 'proof'];
  if (i.asking) return 'waits on an answer';
  const q = quietFor(i, data.today);
  if (q === undefined) return i.class === 'not-started' ? 'not started' : 'no proof yet';
  if (isQuiet(i, data)) return `quiet ${q}d`;
  return q === 0 ? 'proof today' : `proof ${q}d`;
}

/** Its forecast or its finish in words. */
export function finishWords(i: RoadmapItem): string {
  if (i.ended) return `done ${shortDay(i.ended)}`;
  if (i.class === 'done') return 'done';
  if (i.class === 'parked') return i.stateText;
  if (i.forecast) return `${isLate(i) ? 'late: ' : ''}85% by ${shortDay(i.forecast.p85)}`;
  return 'no forecast';
}
