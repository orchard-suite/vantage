/**
 * Which answers of its Playbook a desk kept (VAN-3223): each answer a
 * ticket can show, with how many times it held of how many it was owed, and
 * the tickets behind the count. The talk about how it goes starts from the
 * ones that did not hold.
 */
import { dayOf } from '../../day.ts';
import type { DeskRecord } from '../numbers/record.ts';
import type { What } from '../numbers/shape.ts';
import type { Answer } from './questions.ts';
import { listed } from './words.ts';

const DAY_MS = 86_400_000;

/** One answer as its tickets kept it: an item for each time it was owed. */
export interface Tally {
  readonly kept: readonly string[];
  readonly missed: readonly string[];
}

/** The questions a ticket answers for: a first answer, a solve, the next word, and asking a quiet customer again. */
export const COUNTED = ['answer', 'solve', 'hears', 'chase'] as const;
export type Counted = (typeof COUNTED)[number];

const CASES: Readonly<Record<Counted, What>> = { answer: 'first', solve: 'solve', hears: 'word', chase: 'chase' };

/** What one desk kept, by its cases. */
export function keptOn(record: DeskRecord, desk: string): Readonly<Record<Counted, Tally>> {
  const tally = (what: What): Tally => {
    const all = record.cases.filter((c) => c.what === what && c.desk === desk);
    return { kept: all.filter((c) => c.good).map((c) => c.of), missed: all.filter((c) => !c.good).map((c) => c.of) };
  };
  return Object.fromEntries(COUNTED.map((q) => [q, tally(CASES[q])])) as Record<Counted, Tally>;
}

/** How many times an answer must have been owed before it says anything, and the share that counts as kept. */
const ENOUGH = 3;
const HELD = 0.9;
const GAPS: Readonly<Record<Counted, (missed: string) => string>> = {
  answer: (n) => `${n} first answers went out late`,
  solve: (n) => `${n} tickets were solved late`,
  hears: (n) => `${n} next words came later than we said`,
  chase: (n) => `${n} quiet customers were not asked again in time`,
};
const COUNT = ['', 'One thing is', 'Two things are', 'Three things are', 'Four things are'];

/** What to talk about, from the answers that did not hold. */
export function agendaOf(t: Readonly<Record<Counted, Tally>> | undefined): string {
  const owed = COUNTED.map((q) => ({ q, missed: t?.[q].missed.length ?? 0, of: (t?.[q].missed.length ?? 0) + (t?.[q].kept.length ?? 0) })).filter((x) => x.of >= ENOUGH);
  const gaps = owed.filter((x) => (x.of - x.missed) / x.of < HELD).map((x) => GAPS[x.q](`${x.missed} of ${x.of}`));
  if (gaps.length) return `${COUNT[gaps.length]} ready: ${listed(gaps)}.`;
  return owed.length ? 'Nothing is off. What your tickets can show was kept in the last 30 days.' : 'Your tickets say too little yet. What the desk did not keep shows here before the day.';
}

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const plus = (day: string, n: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** The day of the next talk, by the answer to when it is; none where there is none. Every second week counts from the day it was decided. */
export function talkDay(a: Answer, decided: string | undefined, now = Date.now()): string | undefined {
  const want = WEEKDAYS.indexOf(a.with['day'] ?? 'wed');
  const from = (day: string): string => plus(day, (want - new Date(`${day}T12:00:00Z`).getUTCDay() + 7) % 7);
  const today = dayOf(now);
  if (a.pick[0] === 'month') {
    const first = from(`${today.slice(0, 7)}-01`);
    return first >= today ? first : from(`${plus(`${today.slice(0, 7)}-28`, 5).slice(0, 7)}-01`);
  }
  if (a.pick[0] !== 'two-weeks') return undefined;
  let day = from(dayOf(decided ?? now));
  while (day < today) day = plus(day, 14);
  return day;
}
