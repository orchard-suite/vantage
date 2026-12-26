/**
 * How each run on a goal stopped, in a sentence a person reads (VAN-3191).
 * The question the hub asks once a goal stopped more than once names each
 * ending, so its person rules on what happened and never on a count.
 */
import type { Db } from '../db/db.ts';
import { shortWhen } from '../floor/words.ts';
import type { EventData } from './state.ts';

/** A run's own words for why it failed, cut to one line. */
const short = (text: string): string => {
  const one = text.trim().split('\n')[0] ?? '';
  return one.length > 90 ? `${one.slice(0, 87).trimEnd()}...` : one;
};

export type Ending = Extract<EventData, { type: 'run-ended' } | { type: 'released' }>;

/** One ending in words; none for an end that finished the work or handed it on, or that its machine made by starting again. */
export function stopWords(d: Ending): string | undefined {
  if (d.type === 'run-ended') {
    if (d.outcome === 'failed') return `It failed${d.summary ? `: ${short(d.summary)}` : ' and did not say why.'}${d.summary && d.retry === false ? ' It said trying again will not help.' : ''}`;
    if (d.outcome === 'budget') return 'It used up its budget before it finished.';
    if (d.outcome === 'aborted') return 'It was stopped before it finished.';
    return undefined;
  }
  if (d.how === 'lapsed') return 'It stopped checking in, so the hub let go of the work for it.';
  if (d.how === 'lost') return 'It stopped answering and did not come back.';
  if (d.how === 'exited') return 'Its session closed before it finished.';
  if (d.how === 'rested' || d.how === 'restarted') return d.note ? `It was cut off: ${short(d.note)}${/[.!?]$/.test(short(d.note)) ? '' : '.'}` : 'It ended its turn before the work was done.';
  return undefined;
}

/** The most lines of endings one question shows, the newest kept: a card is cut at its size limit, and the last ending is the one its person rules on. */
const LINES_MAX = 5;

/** Endings in a row that say one thing are one line: how often, and from when to when. */
export function foldStops(stops: readonly { readonly when: string; readonly words: string }[]): string[] {
  const runs: { first: string; last: string; n: number; words: string }[] = [];
  for (const s of stops) {
    const run = runs.at(-1);
    if (run?.words === s.words) {
      run.last = s.when;
      run.n++;
    } else runs.push({ first: s.when, last: s.when, n: 1, words: s.words });
  }
  return runs.slice(-LINES_MAX).map((r) => (r.n === 1 ? `${r.first}: ${r.words}` : `${r.n} times, ${r.first} to ${r.last}: ${r.words}`));
}

/** The last endings of the runs on a goal that left it unfinished, oldest first, each with when. */
export async function stopsOf(db: Db, goalId: string, tries: number): Promise<string[]> {
  const rows = await db.query<{ data: Ending; at: Date }>("select data, at from item_events where item_id = $1 and type in ('run-ended', 'released') order by position desc limit 40", [goalId]);
  const stops = rows.flatMap((r) => {
    const words = stopWords(r.data);
    return words ? [{ when: shortWhen(r.at.toISOString()), words }] : [];
  });
  return foldStops(stops.slice(0, tries).reverse());
}
