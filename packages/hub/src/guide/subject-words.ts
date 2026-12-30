/**
 * What an agent or a tool says of itself, in the words a reader of its page
 * takes in at a glance: when it works, what it uses, and what it can touch.
 * Every word comes from its template and its install, so none can go stale.
 */
import type { JobTrigger } from '../jobs/install.ts';
import { periodsOf, timesOf, type Option, type Values } from '../jobs/fit.ts';
import type { Facts } from '../templates/store.ts';
import { clockOf, cronWhen, listed } from './cron-words.ts';

export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** The names a template lists in one field, each without what follows its colon. */
export const namesIn = (field: string): string[] => [...new Set(field.split(',').map((x) => x.split(':')[0]!.trim()).filter(Boolean))];

const WHEN: Readonly<Record<Exclude<JobTrigger['on'], 'schedule' | 'nightly' | 'times'>, string>> = {
  live: 'When you ask Sprout',
  turns: 'A few minutes after a conversation of yours goes quiet',
  journal: 'Once a day, after you write in your journal',
  item: 'When work in its space changes',
  triage: 'When a request comes in',
  intake: 'When a request comes in from another hub',
  released: 'When work ships and nobody closed it',
  showcase: 'When finished work is owed a showcase',
  stale: 'When approved work goes out of date',
  plan: 'When a plan gains work, or stops moving',
  review: 'When a job is due to be graded',
};
/** When a person's own conversation with an agent works. */
export const ASKED = 'When you ask it';

/** When an install works: the times its person picked, its schedule, or what starts it. */
export function whenOf(t: JobTrigger, options: readonly Option[], values: Values | undefined): string {
  if (t.on === 'schedule') return cronWhen(t.cron);
  if (t.on === 'nightly') return `Each night, ${clockOf(t.at)}`;
  if (t.on !== 'times') return WHEN[t.on];
  const times = timesOf(options, values);
  if (times.length) return `Each day, ${listed(times.map(clockOf))}`;
  const often = periodsOf(options, values);
  return often.length ? listed(often.map(cronWhen)) : 'At the times you pick';
}

/** Which tools it uses, by the names people know them by. */
export const usesOf = (facts: Pick<Facts, 'tools'>, named: ReadonlyMap<string, string>): string[] => namesIn(facts.tools).map((n) => named.get(n) ?? capital(n));

/** What it can touch. `whose` is what holds it where its template names no more. */
export function touchOf(facts: Pick<Facts, 'fence' | 'reach' | 'repositories' | 'covers'>, own: boolean, suggests: boolean): string {
  if (own || facts.covers.toLowerCase() === 'personal') return 'Your own things only';
  if (suggests) return 'Nothing by itself. A person says yes first';
  const past = [...namesIn(facts.repositories), ...facts.reach.split(',').map((x) => x.trim()).filter(Boolean)];
  return past.length ? capital(listed(past)) : facts.covers ? 'What its space holds' : 'Only what you can change yourself';
}

/** What changed in an agent or a tool since its page was last right, in one or two sentences. */
export function movedSays(change: { readonly added: readonly string[]; readonly gone: readonly string[] } | undefined): string {
  if (!change) return '';
  const of = (lines: readonly string[], kind: string): string => listed(lines.flatMap((x) => (x.startsWith(`${kind}: `) ? [x.slice(kind.length + 2)] : [])));
  const [uses, reaches, left, lost] = [of(change.added, 'uses'), of(change.added, 'reaches'), of(change.gone, 'uses'), of(change.gone, 'reaches')];
  return [...(uses ? [`It now uses ${uses} too.`] : []), ...(reaches ? [`It can now reach ${reaches}.`] : []), ...(left ? [`It no longer uses ${left}.`] : []), ...(lost ? [`It can no longer reach ${lost}.`] : [])].join(' ');
}

/** Its version, and whether its tests passed. */
export const versionOf = (version: number, tested: string): string => (/^passed/i.test(tested) ? `${version}, and its tests passed` : tested ? `${version}, tests ${tested.toLowerCase()}` : String(version));
