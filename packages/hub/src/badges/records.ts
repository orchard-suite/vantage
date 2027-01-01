/**
 * Runs and bests (VAN-5102), worked out from the days deeds fell on. Each
 * answers the times its value grew, so a level knows the moment it was
 * reached. A week is Monday to Friday where a record says so, and Monday
 * to Sunday where it counts a week's work; nothing here ends early, runs
 * out, or asks for a day off to be worked.
 */
import { addDays, isWeekday, mondayOf } from './days.ts';
import type { Measure, RecordName } from './catalog.ts';

/** One deed as a record reads it. */
export interface Done {
  readonly thing: string;
  readonly at: Date;
  /** The day it fell on where the person was. */
  readonly day: string;
  readonly until?: Date | null;
}

/** The value a record grew to, and when. */
export interface Step {
  readonly value: number;
  readonly at: Date;
}

/** The deed each record is worked out from. */
export const RECORD_DEEDS: Readonly<Record<RecordName, string>> = {
  air: 'flight',
  years: 'signed-in',
  'full-week': 'proven',
  steady: 'proven',
  rise: 'proven',
  'page-a-day': 'page',
  'question-a-day': 'question-day',
  'clear-desk': 'clear-week',
  true: 'true-week',
  'best-night': 'night',
  'desk-weeks': 'answered-request',
};

/** The deeds a measure reads; a badge about other badges reads none. */
export const deedsOf = (m: Measure): readonly string[] => ('count' in m ? [m.count] : 'first' in m ? [m.first, m.then] : 'holds' in m ? [m.holds] : 'record' in m ? [RECORD_DEEDS[m.record]] : []);

/** Things finished in one week, for it to count toward Steady Hand. */
const STEADY = 5;

const byTime = (a: Step, b: Step): number => a.at.getTime() - b.at.getTime() || a.value - b.value;

/** Only the steps that beat every one before them. */
function growing(steps: Step[]): Step[] {
  let best = 0;
  return steps.sort(byTime).filter((s) => s.value > best && ((best = s.value), true));
}

function grouped(deeds: readonly Done[], key: (d: Done) => string): Map<string, Done[]> {
  const out = new Map<string, Done[]>();
  for (const d of [...deeds].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    const k = key(d);
    const held = out.get(k);
    if (held) held.push(d);
    else out.set(k, [d]);
  }
  return out;
}

/** For each week whose five weekdays all have one, the fewest any of them has, and when the last of the five got there. */
function everyWeekday(deeds: readonly Done[]): Step[] {
  const days = grouped(deeds.filter((d) => isWeekday(d.day)), (d) => d.day);
  const steps: Step[] = [];
  for (const monday of new Set([...days.keys()].map(mondayOf))) {
    const week = [0, 1, 2, 3, 4].map((n) => days.get(addDays(monday, n)) ?? []);
    const least = Math.min(...week.map((d) => d.length));
    for (let n = 1; n <= least; n++) steps.push({ value: n, at: new Date(Math.max(...week.map((d) => d[n - 1]!.at.getTime()))) });
  }
  return steps;
}

/** Runs of weeks: each week answers the moment it counted, given the run it would join; the run's length is the value. */
function runs(weeks: ReadonlyMap<string, Date>): Step[] {
  let length = 0;
  let last = '';
  return [...weeks].sort(([a], [b]) => (a < b ? -1 : 1)).map(([week, at]) => {
    length = last && addDays(last, 7) === week ? length + 1 : 1;
    last = week;
    return { value: length, at };
  });
}

/** The most that were under way at one moment. */
function overlap(deeds: readonly Done[]): Step[] {
  const spans = new Map<string, { from: number; to: number }>();
  for (const d of deeds) {
    const from = d.at.getTime();
    const to = (d.until ?? d.at).getTime();
    const held = spans.get(d.thing);
    spans.set(d.thing, held ? { from: Math.min(held.from, from), to: Math.max(held.to, to) } : { from, to });
  }
  const moves = [...spans.values()].flatMap((s) => [{ at: s.from, by: 1 }, { at: s.to, by: -1 }]).sort((a, b) => a.at - b.at || a.by - b.by);
  let now = 0;
  return moves.map((m) => ({ value: (now += m.by), at: new Date(m.at) }));
}

/** Each time a record's value grew. `now` is the moment it is worked out. */
export function steps(name: RecordName, deeds: readonly Done[], now: Date): Step[] {
  if (name === 'full-week' || name === 'page-a-day') return growing(everyWeekday(deeds));
  if (name === 'air') return growing(overlap(deeds));
  if (name === 'question-a-day') {
    // Any weeks, in a row or not.
    return growing(everyWeekday(deeds).filter((s) => s.value === 1).sort(byTime).map((s, i) => ({ value: i + 1, at: s.at })));
  }
  if (name === 'clear-desk' || name === 'true') return growing(runs(new Map(deeds.map((d) => [d.thing, d.at]))));
  if (name === 'best-night') return growing([...grouped(deeds, (d) => d.day).values()].flatMap((night) => night.map((d, i) => ({ value: i + 1, at: d.at }))));
  if (name === 'years') {
    const since = deeds[0]?.at;
    const out: Step[] = [];
    if (since) {
      for (let n = 1; ; n++) {
        const at = new Date(since);
        at.setUTCFullYear(at.getUTCFullYear() + n);
        if (at > now) break;
        out.push({ value: n, at });
      }
    }
    return out;
  }
  const weeks = grouped(deeds, (d) => mondayOf(d.day));
  if (name === 'steady') return growing(runs(new Map([...weeks].filter(([, d]) => d.length >= STEADY).map(([w, d]) => [w, d[STEADY - 1]!.at]))));
  if (name === 'desk-weeks') return growing(runs(new Map([...weeks].map(([w, d]) => [w, d[0]!.at]))));
  // rise: a week counts from the moment it passed the week before it, which had work of its own.
  const rose = new Map<string, Date>();
  for (const [week, done] of weeks) {
    const before = weeks.get(addDays(week, -7))?.length ?? 0;
    if (before && done.length > before) rose.set(week, done[before]!.at);
  }
  return growing(runs(rose));
}
