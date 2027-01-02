/** How an item's builder worked, in words (VAN-5106): what its pulse counts, and each stretch and wait as its list says it. */
import { pauseMinutes, spanText, stretchMinutes, tightText, type PauseOn, type Stretch } from '@vantage/layout/folded-lane';
import { dayOf, minuteText, shortDay } from '../../../hub/src/day.ts';

/** When a stretch began, under its lane: `6:25 AM`, `Yesterday 1:42 PM`, or the day left out where there is little room. */
export function beganText(at: string, now: number, tight = false): string {
  const day = dayOf(at);
  return tight || day === dayOf(now) ? minuteText(at) : `${shortDay(day, dayOf(now))} ${minuteText(at)}`;
}

/** How long it worked and how long it waited, in minutes. */
export function totalsOf(all: readonly Stretch[], now: number): { readonly worked: number; readonly waited: number } {
  return all.reduce((n, s) => ({ worked: n.worked + stretchMinutes(s, now), waited: n.waited + (s.then ?? []).reduce((m, p) => m + pauseMinutes(p, now), 0) }), { worked: 0, waited: 0 });
}

/** What each wait is called in a sum, over and still going. */
const SUM: Readonly<Record<PauseOn, readonly [was: string, is: string]>> = {
  you: ['waited on you', 'waiting on you'],
  person: ['waited on someone else', 'waiting on someone else'],
  work: ['waited on work', 'waiting on work'],
  job: ['waited on a job', 'waiting on a job'],
  rest: ['paused', 'paused'],
};

/** How it went in one line, each kind of wait by itself: `Worked 2h 05m · waited on you 2h 40m · waiting on work 10m`. */
export function sumText(all: readonly Stretch[], now: number): string {
  const pauses = all.flatMap((s) => s.then ?? []);
  const waits = (Object.keys(SUM) as PauseOn[]).flatMap((on) => {
    const these = pauses.filter((p) => p.on === on);
    const m = these.reduce((n, p) => n + pauseMinutes(p, now), 0);
    return m >= 1 ? [`${SUM[on][these.some((p) => !p.to) ? 1 : 0]} ${tightText(m)}`] : [];
  });
  return [`Worked ${tightText(totalsOf(all, now).worked)}`, ...waits].join(' \u00b7 ');
}

/** All its work in one line, for work that is over: `Worked 2h 40m over 2 days.` */
export function overText(all: readonly Stretch[], now: number): string {
  const days = new Set(all.map((s) => dayOf(s.from))).size;
  return `Worked ${spanText(totalsOf(all, now).worked)}${days > 1 ? ` over ${days} days` : ''}.`;
}

const ON: Readonly<Record<PauseOn, readonly [was: string, is: string]>> = {
  you: ['Waited for your answer', 'Waits for your answer'],
  person: ['Waited for an answer', 'Waits for an answer'],
  work: ['Waited for another work item to finish', 'Waits for another work item to finish'],
  job: ['Waited for a job to finish', 'Waits for a job to finish'],
  rest: ['Paused', 'Paused'],
};
const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** One line of the list a pulse opens. */
export interface PulseLine {
  readonly id: string;
  readonly key: 'work' | 'you' | 'other';
  readonly text: string;
  readonly long: string;
}

/** Every stretch and wait, newest first. */
export function pulseLines(all: readonly Stretch[], now: number): PulseLine[] {
  return all
    .flatMap((s): PulseLine[] => {
      const again = s.restarts ? `restarted ${times(s.restarts)} by itself` : '';
      const text = s.to ? [s.long ? 'Worked. A long stretch' : 'Worked', again].filter(Boolean).join(', ') : [s.long ? `Working now. A long stretch since ${beganText(s.long, now)}` : 'Working now', again].filter(Boolean).join(', ');
      const work: PulseLine = { id: s.from, key: 'work', text, long: spanText(stretchMinutes(s, now)) };
      return [work, ...(s.then ?? []).map((p): PulseLine => ({ id: `${s.from}:${p.from}`, key: p.on === 'you' || p.on === 'person' ? 'you' : 'other', text: ON[p.on][p.to ? 0 : 1], long: spanText(pauseMinutes(p, now)) }))];
    })
    .reverse();
}
