/**
 * A service desk's queue as rows: what each says, how long it has, and the
 * order they stand in. Pure, so the hub that reads the queue and the page
 * that draws it say the same words.
 */
import { dayOf, minuteText, nearDay, shortDay } from '../day.ts';
import type { Customer } from './customers/shape.ts';

/** What a row owes, and by when. */
export interface Owed {
  /** `word`: the desk owes the customer its next word. `chase`: it asks them again. */
  readonly what: 'answer' | 'word' | 'chase' | 'resolve' | 'call';
  /** In place of asking them again: the desk calls them, the ticket closes, or whoever has it says what becomes of it. */
  readonly then?: 'call' | 'close' | 'owner';
  /** When it runs out. */
  readonly at: string;
  /** Past its time: how much working time ago, in milliseconds. */
  readonly late?: number;
}

export interface DeskRow {
  /** A ticket by its item's id; a call as `call:<key>`, and a mail as `mail:<key>`. */
  readonly id: string;
  readonly kind: 'ticket' | 'call' | 'mail';
  readonly title: string;
  /** A ticket's key. */
  readonly key?: string;
  /** A ticket's page. */
  readonly href?: string;
  /** The number a call is returned to, whole. */
  readonly number?: string;
  /** Who asked, as the hub names them. */
  readonly who?: string;
  /** Who wrote a mail, and from where: Dee at Ember. On a call from someone by name, their customer. */
  readonly from?: string;
  /** Whose customer a call or a mail is. */
  readonly customer?: Customer;
  /** The person at the customer, by the catalog's key. */
  readonly contact?: string;
  /** How long a voicemail is, in seconds. */
  readonly seconds?: number;
  readonly priority?: string;
  /** What else a row says of itself, in whole sentences. */
  readonly says?: string;
  /** What its type asks and its mail did not say, while it needs a look (VAN-3163). */
  readonly look?: readonly string[];
  /** Its desk, when the reader stands on more than one. */
  readonly desk?: string;
  /** Whose it is, as the hub names them; none when nobody has it. */
  readonly owner?: string;
  readonly mine?: true;
  /** Who has it, by id, when a person does. */
  readonly of?: string;
  /** Its owner is away, and the reader covers for them. */
  readonly covered?: true;
  /** It waits on the one who asked; what it owes is then when the desk asks them again. */
  readonly waits?: true;
  readonly owed?: Owed;
  /** Its desk puts it above everything that is not High too. */
  readonly ahead?: true;
  /** Nobody has it, and its desk's manager says who does. */
  readonly held?: true;
  /** The hours of its desk's working day, when they are not the page's. */
  readonly dayHours?: number;
  /** When it came in. */
  readonly since: string;
}

/** The queue's three cuts: what the reader may act on, everything that needs the desk, and what waits on someone else. */
export const CUTS = ['mine', 'everyone', 'waiting'] as const;
export type Cut = (typeof CUTS)[number];

export const inCut = (r: DeskRow, cut: Cut): boolean => (cut === 'waiting' ? r.waits === true : !r.waits && (cut === 'everyone' || r.mine === true || (r.owner === undefined && !r.held)));

const MINUTE = 60_000;
/** A time this near is worth a look. */
const NEAR_MS = 60 * MINUTE;

/**
 * The one longest past its time first, then the one that runs out next;
 * what promises no time comes last, the oldest first. A customer who went
 * quiet is asked again after everyone who waits on the desk within the hour.
 * A desk that works High tickets first has those above the rest.
 */
export function byOwed(now: number): (a: DeskRow, b: DeskRow) => number {
  const at = (r: DeskRow): number => (r.owed ? Date.parse(r.owed.at) : Infinity);
  const due = (r: DeskRow): number => (r.owed?.what === 'chase' ? Math.max(at(r), now + NEAR_MS) : at(r));
  const by = (x: number, y: number): number => (x === y ? 0 : x - y);
  return (a, b) => Number(b.ahead ?? false) - Number(a.ahead ?? false) || by(due(a), due(b)) || by(at(a), at(b)) || a.since.localeCompare(b.since) || a.id.localeCompare(b.id);
}

/** A length of time in the two parts that matter: 12 min, 1 h 20, 2 days. */
export function lengthText(ms: number, dayHours: number): string {
  const min = Math.max(1, Math.round(ms / MINUTE));
  if (min < 60) return `${min} min`;
  const hours = Math.floor(min / 60);
  if (hours < dayHours) return min % 60 ? `${hours} h ${min % 60}` : `${hours} h`;
  const days = Math.round(min / 60 / dayHours);
  return days === 1 ? '1 day' : `${days} days`;
}

const CHASE: Readonly<Record<NonNullable<Owed['then']>, readonly [now: string, later: string]>> = { call: ['Call them now', 'Call them'], close: ['Closes by itself', 'Closes'], owner: ['Decide now', 'Decide'] };

const LEFT: Readonly<Record<Owed['what'], string>> = { answer: 'First reply', word: 'Next word', chase: 'Ask again', resolve: 'Solve', call: 'Call back' };

/** A row's time in a few words, and how much it presses. */
export function timeOf(r: DeskRow, pageDayHours: number, now: number): { readonly text: string; readonly tone: 'bad' | 'warn' | 'plain' } {
  if (!r.owed) return { text: `Since ${dayOf(r.since) === dayOf(now) ? minuteText(r.since) : nearDay(dayOf(r.since), dayOf(now))}`, tone: 'plain' };
  const due = Date.parse(r.owed.at);
  const dayHours = r.dayHours ?? pageDayHours;
  const chase = r.owed.then ? CHASE[r.owed.then] : undefined;
  // Nobody is late to ask a customer again: it is simply time.
  if (r.owed.what === 'chase' && due <= now) return { text: chase?.[0] ?? 'Ask again now', tone: r.owed.then === 'close' ? 'plain' : 'warn' };
  if (r.owed.late !== undefined || due <= now) return { text: `Late ${lengthText(r.owed.late ?? now - due, dayHours)}`, tone: 'bad' };
  const left = due - now;
  const on = dayOf(due);
  const words = on === dayOf(now) ? `in ${lengthText(left, 24)}` : `${r.owed.what === 'chase' ? '' : 'by '}${dayWord(on, now)}`;
  return { text: `${chase?.[1] ?? LEFT[r.owed.what]} ${words}`, tone: !r.waits && left <= NEAR_MS ? 'warn' : 'plain' };
}

/** A time inside a sentence: at 9:40 AM today, and on any other day by the day. */
export function whenSaid(at: number, now: number): string {
  const day = dayOf(at);
  if (day === dayOf(now)) return `at ${minuteText(at)}`;
  const ahead = at > now;
  const near = shortDay(day, dayOf(now));
  return near === 'Yesterday' ? 'yesterday' : ahead ? `${dayWord(day, now) === 'tomorrow' ? '' : 'on '}${dayWord(day, now)}` : Date.parse(dayOf(now)) - Date.parse(day) < 7 * 86_400_000 ? `on ${weekday(day)}` : `on ${near}`;
}

/** A time to come, as a person sets it: today at 2:00 PM, Monday at 9:00 AM. */
export const timeAhead = (at: number, now: number): string => `${dayOf(at) === dayOf(now) ? 'today' : dayWord(dayOf(at), now)} at ${minuteText(at)}`;

const weekday = (day: string): string => new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));

/** A day ahead by its name while that says which, else by its date. */
export function dayWord(day: string, now: number): string {
  const days = Math.round((Date.parse(day) - Date.parse(dayOf(now))) / 86_400_000);
  if (days === 1) return 'tomorrow';
  return days < 7 ? weekday(day) : shortDay(day, dayOf(now));
}
