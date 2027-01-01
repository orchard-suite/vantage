/** How an item's builder worked, in words (VAN-5106): what its pulse counts, and each stretch and wait as its list says it. */
import { pauseMinutes, spanText, stretchMinutes, type PauseOn, type Stretch } from '@vantage/layout/folded-lane';
import { dayOf, minuteText, shortDay } from '../../../hub/src/day.ts';

/** When a stretch began, under its lane: `6:25 AM`, `Yesterday 1:42 PM`, or the day left out where there is little room. */
export function beganText(at: string, now: number, tight = false): string {
  const day = dayOf(at);
  return tight || day === dayOf(now) ? minuteText(at) : `${shortDay(day, dayOf(now))} ${minuteText(at)}`;
}

/** How long it worked and how long it waited, in minutes. */
export function totalsOf(all: readonly Stretch[], now: number): { readonly worked: number; readonly waited: number } {
  return all.reduce((n, s) => ({ worked: n.worked + stretchMinutes(s, now), waited: n.waited + (s.then ? pauseMinutes(s.then, now) : 0) }), { worked: 0, waited: 0 });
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
      if (!s.then) return [work];
      const on = s.then.on;
      return [work, { id: `${s.from}:then`, key: on === 'you' || on === 'person' ? 'you' : 'other', text: ON[on][s.then.to ? 0 : 1], long: spanText(pauseMinutes(s.then, now)) }];
    })
    .reverse();
}
