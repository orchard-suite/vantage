/**
 * The Desk's words (VAN-5017, VAN-5024): its lanes, how long a row has
 * waited, how urgent a horizon reads, and days to a milestone. Pure, so the
 * Desk in the browser says the same.
 */
import { dayOf } from '../day.ts';

export const LANES = ['approve', 'answer', 'do', 'decide', 'start', 'check'] as const;
export type Lane = (typeof LANES)[number];

/** Whether a lane holds asks the badge counts: never what to start, never upkeep. */
export const isAsk = (lane: Lane): boolean => lane !== 'start' && lane !== 'check';

/** Each lane's word, as the tabs, the rows, and the stage show it. */
export const LANE_WORD: Record<Lane, string> = { decide: 'Decide', approve: 'Approve', answer: 'Answer', do: 'Do', start: 'Start', check: 'Upkeep' };

/** How long a row has waited, in its largest unit: 12m, 3h, 4d. */
export function ageOf(at: string, now = Date.now()): string {
  const t = Date.parse(at);
  if (Number.isNaN(t)) return '';
  const m = Math.max(0, Math.floor((now - t) / 60_000));
  if (m < 60) return `${Math.max(1, m)}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

/** How urgent a word in an item's horizon or priority label is: 3 most, 1 least, 2 when it says nothing. */
const URGENCY: Readonly<Record<string, number>> = { now: 3, critical: 3, urgent: 3, highest: 3, high: 3, next: 2, medium: 2, normal: 2, later: 1, low: 1, lowest: 1 };

export function urgencyOf(word: string | null): number {
  return word ? (URGENCY[word.toLowerCase()] ?? 2) : 2;
}

/** Days from today to a day, as a row says it: 8d, today, 2d late. */
export function daysTo(date: string, now: number): { readonly n: number; readonly text: string } {
  const n = Math.round((Date.parse(date) - Date.parse(dayOf(now))) / 86_400_000);
  return { n, text: n < 0 ? `${-n}d late` : n === 0 ? 'today' : `${n}d` };
}
