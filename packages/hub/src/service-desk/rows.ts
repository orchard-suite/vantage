/**
 * A service desk's queue as rows: what each says, how long it has, and the
 * order they stand in. Pure, so the hub that reads the queue and the page
 * that draws it say the same words.
 */
import { dayOf, minuteText, nearDay, shortDay } from '../day.ts';

/** What a row owes, and by when. */
export interface Owed {
  readonly what: 'answer' | 'resolve' | 'call';
  /** When it runs out. */
  readonly at: string;
  /** Past its time: how much working time ago, in milliseconds. */
  readonly late?: number;
}

export interface DeskRow {
  /** A ticket by its item's id; a call as `call:<key>`. */
  readonly id: string;
  readonly kind: 'ticket' | 'call';
  readonly title: string;
  /** A ticket's key. */
  readonly key?: string;
  /** A ticket's page. */
  readonly href?: string;
  /** The number a call is returned to, whole. */
  readonly number?: string;
  /** Who asked, as the hub names them. */
  readonly who?: string;
  readonly priority?: string;
  /** What else a row says of itself, in whole sentences. */
  readonly says?: string;
  /** Its desk, when the reader stands on more than one. */
  readonly desk?: string;
  /** Whose it is, as the hub names them; none when nobody has it. */
  readonly owner?: string;
  readonly mine?: true;
  /** It waits on the one who asked. */
  readonly waits?: true;
  readonly owed?: Owed;
  /** When it came in. */
  readonly since: string;
}

/** The queue's three cuts: what the reader may act on, everything that needs the desk, and what waits on someone else. */
export const CUTS = ['mine', 'everyone', 'waiting'] as const;
export type Cut = (typeof CUTS)[number];

export const inCut = (r: DeskRow, cut: Cut): boolean => (cut === 'waiting' ? r.waits === true : !r.waits && (cut === 'everyone' || r.mine === true || r.owner === undefined));

/** The one longest past its time first, then the one that runs out next; what promises no time comes last, the oldest first. */
export function byOwed(a: DeskRow, b: DeskRow): number {
  const due = (r: DeskRow): number => (r.owed ? Date.parse(r.owed.at) : Infinity);
  return (due(a) === due(b) ? a.since.localeCompare(b.since) : due(a) - due(b)) || a.id.localeCompare(b.id);
}

const MINUTE = 60_000;
/** A time this near is worth a look. */
const NEAR_MS = 60 * MINUTE;

/** A length of time in the two parts that matter: 12 min, 1 h 20, 2 days. */
function lengthText(ms: number, dayHours: number): string {
  const min = Math.max(1, Math.round(ms / MINUTE));
  if (min < 60) return `${min} min`;
  const hours = Math.floor(min / 60);
  if (hours < dayHours) return min % 60 ? `${hours} h ${min % 60}` : `${hours} h`;
  const days = Math.round(min / 60 / dayHours);
  return days === 1 ? '1 day' : `${days} days`;
}

const LEFT: Readonly<Record<Owed['what'], string>> = { answer: 'First reply', resolve: 'Solve', call: 'Call back' };

/** A row's time in a few words, and how much it presses. */
export function timeOf(r: DeskRow, dayHours: number, now: number): { readonly text: string; readonly tone: 'bad' | 'warn' | 'plain' } {
  if (r.waits || !r.owed) return { text: `Since ${dayOf(r.since) === dayOf(now) ? minuteText(r.since) : nearDay(dayOf(r.since), dayOf(now))}`, tone: 'plain' };
  const due = Date.parse(r.owed.at);
  if (r.owed.late !== undefined || due <= now) return { text: `Late ${lengthText(r.owed.late ?? now - due, dayHours)}`, tone: 'bad' };
  const left = due - now;
  const on = dayOf(due);
  const words = on === dayOf(now) ? `in ${lengthText(left, 24)}` : `by ${dayWord(on, now)}`;
  return { text: `${LEFT[r.owed.what]} ${words}`, tone: left <= NEAR_MS ? 'warn' : 'plain' };
}

/** A day ahead by its name while that says which, else by its date. */
function dayWord(day: string, now: number): string {
  const days = Math.round((Date.parse(day) - Date.parse(dayOf(now))) / 86_400_000);
  if (days === 1) return 'tomorrow';
  return days < 7 ? new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`)) : shortDay(day, dayOf(now));
}
