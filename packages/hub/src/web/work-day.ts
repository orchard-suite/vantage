/**
 * The work list's day groups (VAN-5073): the items filed on each day, under
 * a head that says in one sentence what came in and from whom: "25 filed:
 * 22 requests and 3 work items; 22 from a requester and 3 from you." Each
 * name in it is a link that narrows the list to what that person filed.
 * A kind reads by the word for its job where the space keeps one.
 * Pure.
 */
import type { BaseKind } from '@vantage/model';
import { ONE_OF_JOB, ONE_PER_SPACE } from '../tracking/kind-words.ts';
import { nameOf } from './people.ts';
import type { Group, Grouping, SayPart } from './list/model.ts';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const shift = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** A day as a group head names it: Today, Yesterday, or Mon Dec 14, with its year when it is not this one. */
export function dayText(day: string, today: string): string {
  if (day === today) return 'Today';
  if (day === shift(today, -1)) return 'Yesterday';
  const d = new Date(`${day}T00:00:00Z`);
  const year = day.slice(0, 4) === today.slice(0, 4) ? '' : ` ${day.slice(0, 4)}`;
  return `${WEEKDAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}${year}`;
}

/** The date under a day's name, for Today and Yesterday: Wed Dec 16. */
export const dateOf = (day: string, today: string): string | undefined => (day === today || day === shift(today, -1) ? dayText(day, '0000-01-01').replace(/ \d{4}$/, '') : undefined);

/** What a kind reads as on a row and in a sentence: its job's word where it has one, else its own name. `common` marks a word a sentence writes in lower case; a kind's own name keeps its case. */
export function kindWords(name: string, job: BaseKind | undefined): { readonly one: string; readonly many: string; readonly common?: true } {
  const own = job ? ONE_OF_JOB[job] : undefined;
  if (own) return { ...own, common: true };
  const plural = job ? ONE_PER_SPACE[job] : undefined;
  if (plural && plural.endsWith('s')) return { one: plural.slice(0, -1), many: plural, common: true };
  if (/^work$/i.test(name)) return { one: 'Work item', many: 'Work items', common: true };
  return { one: name, many: /s$/i.test(name) ? name : `${name}s` };
}

/** What the day sentence reads of one row: when it was filed, by whom, its kind, and the agent that holds it, if one does. */
export interface DayRow {
  readonly created: string;
  readonly asker?: string | undefined;
  readonly kind: { readonly one: string; readonly many: string; readonly common?: true };
  readonly agent?: string | undefined;
}

const list = (xs: readonly string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** How many filers a sentence names before it counts the rest. */
const NAMED = 3;

/** "22 requests", or "22 requests and 3 work items": a day's kinds, the most first, and how many kinds there were. */
function kindsOf(rows: readonly DayRow[]): { readonly text: string; readonly n: number } {
  const kinds = new Map<string, { n: number; one: string; many: string; common?: true }>();
  for (const r of rows) {
    const k = kinds.get(r.kind.one) ?? { n: 0, ...r.kind };
    k.n++;
    kinds.set(r.kind.one, k);
  }
  const text = list(
    [...kinds.values()]
      .sort((a, b) => b.n - a.n)
      .map((k) => {
        const word = k.n === 1 ? k.one : k.many;
        return `${k.n} ${k.common ? word.toLowerCase() : word}`;
      }),
  );
  return { text, n: kinds.size };
}

/**
 * One day's sentence: what was filed, then who filed it, the most first.
 * A day of one kind says the count once ("3 requests filed by Sam"); a day
 * of several counts them after the total ("25 filed: 22 requests and 3 work
 * items"). With several filers it counts each, and past three it counts the
 * rest, so a day of 65 stays one line. The reader is "you"; an item the hub
 * made has no filer and reads "the hub".
 */
export function daySentence(rows: readonly DayRow[], me: string | undefined, href: (asker: string) => string, fixed = false): SayPart[] {
  const by = new Map<string, number>();
  for (const r of rows) by.set(r.asker ?? '', (by.get(r.asker ?? '') ?? 0) + 1);
  const filers = [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const name = (asker: string): SayPart => (asker ? { text: asker === me ? 'you' : nameOf(asker), href: href(asker) } : { text: 'the hub' });
  const kinds = kindsOf(rows);
  const out: SayPart[] = [{ text: kinds.n === 1 ? `${kinds.text} filed` : `${rows.length} filed: ${kinds.text}` }];
  // Under a filer filter the one filer is already in the bar.
  if (filers.length === 1) return fixed ? [...out, { text: '.' }] : [...out, { text: kinds.n === 1 ? ' by ' : ', from ' }, name(filers[0]![0]), { text: '.' }];
  out.push({ text: '; ' });
  const named = filers.slice(0, filers.length > NAMED + 1 ? NAMED : filers.length);
  const rest = filers.slice(named.length);
  named.forEach(([asker, n], i) => {
    out.push({ text: `${i === 0 ? '' : i === named.length - 1 && !rest.length ? ' and ' : ', '}${n} from ` });
    out.push(name(asker));
  });
  if (rest.length) out.push({ text: `, and ${rest.reduce((t, [, n]) => t + n, 0)} from ${rest.length} others` });
  out.push({ text: '.' });
  return out;
}

/** "22 with the triage agent": how many of a day's rows agents hold, by the agent's name when one holds them all. */
export function heldBy(rows: readonly DayRow[]): string | undefined {
  const held = rows.filter((r) => r.agent);
  if (!held.length) return undefined;
  const agents = new Set(held.map((r) => r.agent));
  return `${held.length} with ${agents.size === 1 ? [...agents][0] : 'agents'}`;
}

/** The day grouping: each day the rows were filed on, newest first, each head with its sentence. */
export function dayGrouping(rows: readonly DayRow[], today: string, me: string | undefined, href: (asker: string) => string, fixed = false): Grouping {
  const days = [...new Set(rows.map((r) => r.created))].sort().reverse();
  const groups = days.map((day): Group => {
    const on = rows.filter((r) => r.created === day);
    const date = dateOf(day, today);
    const held = heldBy(on);
    return { id: day, text: dayText(day, today), ...(date ? { note: date } : {}), ...(held ? { aside: held } : {}), say: daySentence(on, me, href, fixed) };
  });
  return { id: 'created', text: 'Day filed', groups };
}

/** How many rows a day shows before the rest fold into one link: today shows more, since it is what the list is opened for; a day of 65 filings stays a screen. */
export const DAY_ROWS = { today: 10, other: 4 } as const;

/** The rows and day grouping with each day cut to its first rows; a longer day counts the rest and links to the whole day. Its sentence still reads every row. */
export function foldDays<R extends { readonly created: string }>(rows: readonly R[], g: Grouping, href: (day: string) => string): { readonly rows: readonly R[]; readonly grouping: Grouping } {
  const cap = new Map(g.groups.map((x) => [x.id, x.text === 'Today' ? DAY_ROWS.today : DAY_ROWS.other]));
  const seen = new Map<string, number>();
  const kept = rows.filter((r) => {
    const n = (seen.get(r.created) ?? 0) + 1;
    seen.set(r.created, n);
    return n <= (cap.get(r.created) ?? DAY_ROWS.other);
  });
  const groups = g.groups.map((x): Group => {
    const n = seen.get(x.id) ?? 0;
    const shown = cap.get(x.id) ?? DAY_ROWS.other;
    const when = x.text === 'Today' || x.text === 'Yesterday' ? x.text.toLowerCase() : 'that day';
    return n > shown ? { ...x, count: n, more: { text: `Show ${n - shown} more filed ${when}`, href: href(x.id) } } : x;
  });
  return { rows: kept, grouping: { ...g, groups } };
}
