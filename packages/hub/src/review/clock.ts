/**
 * A sprint's clock (plan-clock.ts) as its review draws it (VAN-3211): every
 * stretch as a fraction of the whole, and the times under it in the estate's
 * zone, by the minute, the hour, or the day, as long as the sprint was.
 */
import { calendarDay, dayOf, dayText, instantOf, minuteText, wallOf } from '../day.ts';
import { covered, minutesOf, partsOf, type Lane, type Span, type Stretch } from '../tracking/plan-clock.ts';
import type { ReviewBar, ReviewClock } from './contract.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** What the axis may count in, and the most marks it carries. */
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720].map((m) => m * MINUTE);
const MARKS = 7;
/** A mark nearer an end than this would hang over it. */
const EDGE = { from: 0.02, to: 0.97 };

/** The times under the clock: whole minutes, hours, or days of the estate's own wall clock. */
export function ticksOf({ from, to }: Span): ReviewClock['ticks'] {
  const len = to - from;
  const inDays = len >= 2 * DAY;
  const step = inDays ? Math.ceil(len / DAY / MARKS) * DAY : (STEPS.find((s) => len / s <= MARKS) ?? DAY);
  const [start, end] = [wallOf(from).getTime(), wallOf(to).getTime()];
  const out: { at: number; says: string }[] = [];
  for (let w = Math.ceil(start / step) * step; w <= end; w += step) {
    const instant = instantOf(w);
    const at = (instant.getTime() - from) / len;
    if (at < EDGE.from || at > EDGE.to) continue;
    out.push({ at, says: inDays || w % DAY === 0 ? calendarDay(dayOf(instant)) : minuteText(instant).replace(/ [AP]M$/, '') });
  }
  return out;
}

/** A sprint's start and end as a sentence reads them: two minutes of one day, two days, or a minute on each of two days near each other. */
function endsOf({ from, to }: Span, today: string): { readonly from: string; readonly to: string } {
  const [a, b] = [dayOf(from), dayOf(to)];
  if (a === b) return { from: minuteText(from), to: `${minuteText(to)}${b === today ? '' : ` on ${calendarDay(b, today)}`}` };
  if (to - from >= 2 * DAY) return { from: dayText(a, today), to: dayText(b, today) };
  return { from: `${minuteText(from)} on ${calendarDay(a, today)}`, to: `${minuteText(to)} on ${calendarDay(b, today)}` };
}

const barsOf = (parts: readonly Stretch[], { from, to }: Span): ReviewBar[] => parts.filter((p) => p.phase !== 'idle').map((p) => ({ phase: p.phase, at: (p.from - from) / (to - from), w: (p.to - p.from) / (to - from) }));

/** One item's lane, its three kinds of time in the order the clock ranks them, drawn over each other. */
export function laneBars(lane: Lane, whole: Span): ReviewBar[] {
  return (['other', 'you', 'built'] as const).flatMap((phase) => barsOf(lane[phase].map((s) => ({ ...s, phase })), whole));
}

export const builtIn = (lane: Lane): number => minutesOf(covered(lane.built));

/** The clock as a page draws it, without its lanes. */
export function clockPage(clock: Span & { readonly parts: readonly Stretch[] }, today: string): Omit<ReviewClock, 'lanes' | 'asked'> {
  return { ...endsOf(clock, today), minutes: partsOf(clock.parts), bars: barsOf(clock.parts, clock), ticks: ticksOf(clock) };
}
