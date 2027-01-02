/**
 * The hub's calendar: every day, month, and clock time the hub works out
 * for itself, in the estate's time zone (TIME_ZONE, UTC when unset).
 * Instants are stored in UTC; this is where one becomes something a person
 * reads (a record's Last updated when a write leaves it out, an import's
 * date, a published copy's date, the dates and times on pages, outlines,
 * and text answers) or a boundary the hub counts from (the day and month
 * an AI limit resets on, the wall clock a schedule reads).
 * A day a person gave (a label, a record's decided date) is a calendar day
 * already and never passes through here.
 *
 * The zone is set once, from the configuration, before the hub serves.
 */

let zone = 'UTC';

const formats = new Map<string, Intl.DateTimeFormat>();

/** One formatter per zone that reads every field of the wall clock, and the zone's short name. */
function formatFor(tz: string): Intl.DateTimeFormat {
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short' });
    formats.set(tz, f);
  }
  return f;
}

/** Why a time zone name is not one the hub can use, or undefined when it is. */
export function zoneProblem(tz: string): string | undefined {
  try {
    formatFor(tz);
    return undefined;
  } catch {
    return `${tz} is not an IANA time zone (America/Chicago, Europe/Berlin, UTC)`;
  }
}

/** Sets the estate's time zone; the hub calls it once, at start. */
export function setTimeZone(tz: string): void {
  const problem = zoneProblem(tz);
  if (problem) throw new Error(problem);
  zone = tz;
  turns.clear();
}

/** The estate's time zone. */
export const timeZone = (): string => zone;

/** The calendar day and the clock (`HH:MM`) an instant reads in a zone: a person's own, for a job that runs at their night (VAN-3112). */
export function clockIn(tz: string, at: Date | number): { readonly day: string; readonly clock: string } {
  const p: Record<string, string> = {};
  for (const part of formatFor(tz).formatToParts(at)) p[part.type] = part.value;
  return { day: `${p['year']}-${p['month']}-${p['day']}`, clock: `${p['hour']}:${p['minute']}` };
}

type When = Date | string | number;

const ms = (at: When): number => (typeof at === 'string' ? Date.parse(at) : +at);

interface Reading {
  /** The wall clock, as milliseconds whose UTC fields read it. */
  readonly wall: number;
  /** The zone's short name at that instant: CST, CDT, UTC, GMT+1. */
  readonly abbr: string;
}

function read(at: number): Reading {
  const p: Record<string, string> = {};
  for (const part of formatFor(zone).formatToParts(at)) p[part.type] = part.value;
  const wall = Date.UTC(Number(p['year']), Number(p['month']) - 1, Number(p['day']), Number(p['hour']), Number(p['minute']), Number(p['second']), ((at % 1000) + 1000) % 1000);
  return { wall, abbr: p['timeZoneName'] ?? zone };
}

/** The estate's wall clock at `at`, as a Date whose UTC fields read it. */
export const wallOf = (at: When = Date.now()): Date => new Date(read(ms(at)).wall);

/** How far the estate's wall clock is ahead of UTC at `at`, in milliseconds. */
export function offsetAt(at: When): number {
  const t = ms(at);
  return read(t).wall - t;
}

const DAY_MS = 86_400_000;

/**
 * The instant the estate's wall clock reads `wall` (milliseconds whose UTC
 * fields hold the reading). A reading the clock shows twice gives the first;
 * one it skips is read with the offset from before the skip, so midnight on a
 * day that starts at one gives the day's first instant.
 */
export function instantOf(wall: number): Date {
  const before = offsetAt(wall - DAY_MS);
  const after = offsetAt(wall + DAY_MS);
  const fits = [wall - before, wall - after].filter((t) => read(t).wall === wall);
  return new Date(fits.length ? Math.min(...fits) : wall - before);
}

const pad = (n: number): string => String(n).padStart(2, '0');

const readDay = (at: number): string => new Date(read(at).wall).toISOString().slice(0, 10);

/** Within one UTC day the estate's day turns at most once: when, and the day on each side. */
interface Turn {
  readonly at: number;
  readonly before: string;
  readonly after: string;
}

/** The turn of each UTC day asked about, by its number since 1970: a list of tens of thousands of dates reads the zone's clock a few times a day, not once a date. */
const turns = new Map<number, Turn>();
/** Some eleven years of days. */
const MOST_TURNS = 4_000;

function turnOf(utcDay: number): Turn {
  const held = turns.get(utcDay);
  if (held) return held;
  // The estate's day reads `before` at `lo` and `after` at `hi`, until the two meet at the first instant of the later day.
  let [lo, hi] = [utcDay * DAY_MS, (utcDay + 1) * DAY_MS - 1];
  const [before, after] = [readDay(lo), readDay(hi)];
  if (before === after) hi = lo;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (readDay(mid) === before) lo = mid;
    else hi = mid;
  }
  const turn = { at: hi, before, after };
  if (turns.size >= MOST_TURNS) turns.clear();
  turns.set(utcDay, turn);
  return turn;
}

/** The day `at` falls on in the estate's time zone, as YYYY-MM-DD; today when `at` is left out. */
export function dayOf(at: When = Date.now()): string {
  const t = ms(at);
  if (!Number.isFinite(t)) return readDay(t);
  const turn = turnOf(Math.floor(t / DAY_MS));
  return t < turn.at ? turn.before : turn.after;
}

/** `at` as a person reads it: the day and the minute in the estate's time zone, with the zone's short name (2026-11-27 19:05 CST). */
export function clockOf(at: When): string {
  const r = read(ms(at));
  const w = new Date(r.wall);
  return `${w.toISOString().slice(0, 10)} ${pad(w.getUTCHours())}:${pad(w.getUTCMinutes())} ${r.abbr}`;
}

/** The first instant of the estate's day that `at` falls on. */
export function dayStart(at: When = Date.now()): Date {
  const w = wallOf(at);
  return instantOf(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate()));
}

/** The first instant of a calendar day (YYYY-MM-DD) in the estate's time zone. */
export const dayStartOf = (day: string): Date => instantOf(Date.parse(`${day}T00:00:00Z`));

/** The first instant of the estate's month that `at` falls on. */
export function monthStart(at: When = Date.now()): Date {
  const w = wallOf(at);
  return instantOf(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), 1));
}

/** The first instant of the month `n` months after the one `month` falls in (negative goes back). */
export function addMonths(month: When, n: number): Date {
  const w = wallOf(month);
  return instantOf(Date.UTC(w.getUTCFullYear(), w.getUTCMonth() + n, 1));
}

/** The estate's month `at` falls in, as YYYY-MM. */
export const monthKey = (at: When): string => dayOf(at).slice(0, 7);

/** The first instant of the month a YYYY-MM names, or undefined when it names none. */
export function parseMonth(key: string): Date | undefined {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(key);
  return m ? instantOf(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)) : undefined;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_WHOLE = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const NEAR: Readonly<Record<number, string>> = { [-1]: 'yesterday', 0: 'today', 1: 'tomorrow' };

const dayMs = (day: string): number => Date.parse(`${day}T00:00:00Z`);

/** A day with its weekday, for a line that says "on": Wed, Dec 2, with the year when it is not this one. */
export function weekDay(day: string, today: string = dayOf()): string {
  const d = new Date(dayMs(day));
  return `${WEEKDAYS[d.getUTCDay()]}, ${calendarDay(day, today)}`;
}

/** A calendar day (YYYY-MM-DD) as a person says it: today, yesterday, tomorrow, or Wed, Dec 2, with the year when it is not this one. */
export function dayText(day: string, today: string = dayOf()): string {
  return NEAR[Math.round((dayMs(day) - dayMs(today)) / DAY_MS)] ?? weekDay(day, today);
}

/** A day as a name, which reads the same on any day it is read: Monday, Jan 4. */
export function dayName(day: string): string {
  const d = new Date(dayMs(day));
  return `${WEEKDAYS_WHOLE[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** A day by its date alone, for a column of dates that must read alike: Nov 27, or Nov 27, 2025 in another year. */
export function calendarDay(day: string, today: string = dayOf()): string {
  const d = new Date(dayMs(day));
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}${day.slice(0, 4) === today.slice(0, 4) ? '' : `, ${d.getUTCFullYear()}`}`;
}

/** A day inside a line: today, yesterday, Nov 27, or Nov 27, 2025 in another year. */
export function nearDay(day: string, today: string = dayOf()): string {
  return NEAR[Math.round((dayMs(day) - dayMs(today)) / DAY_MS)] ?? calendarDay(day, today);
}

/** A day as a list row says it, short: Today, Yesterday, Nov 27, or Nov 27, 2025 in another year. */
export function shortDay(day: string, today: string = dayOf()): string {
  const near = nearDay(day, today);
  return near.charAt(0).toUpperCase() + near.slice(1);
}

/** The minute of a day as a person says it: 7:39 PM. */
export function minuteText(at: When): string {
  const w = new Date(read(ms(at)).wall);
  const h = w.getUTCHours();
  return `${h % 12 || 12}:${pad(w.getUTCMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
}

/** An instant inside a sentence: today at 7:39 PM, yesterday at 9:12 AM, Nov 27 at 2:05 PM. */
export const atText = (at: When, today: string = dayOf()): string => `${nearDay(dayOf(at), today)} at ${minuteText(at)}`;

/** An instant as a list row says it, short: its minute when it is today, else its day. */
export const rowTime = (at: When, today: string = dayOf()): string => (dayOf(at) === today ? minuteText(at) : shortDay(dayOf(at), today));

/** An instant as a person says it, in the estate's time zone: today, 7:39 PM CST. */
export function whenText(at: When, today: string = dayOf()): string {
  const r = read(ms(at));
  return `${dayText(new Date(r.wall).toISOString().slice(0, 10), today)}, ${minuteText(at)} ${r.abbr}`;
}

/** When something that was put off comes back: its day alone when it comes back as that day starts, else the day and minute. */
export const backText = (at: When, today: string = dayOf()): string => (minuteText(at) === '12:00 AM' ? dayText(dayOf(at), today) : whenText(at, today));

/** "3h ago" for recent changes, the date for older ones; the exact time rides in the title. */
export function updatedLabel(d: Date, now = Date.now()): string {
  const m = Math.floor((now - d.getTime()) / 60_000);
  if (m < 1) return 'Updated just now';
  if (m < 60) return `Updated ${m}m ago`;
  if (m < 60 * 24) return `Updated ${Math.round(m / 60)}h ago`;
  if (m < 60 * 24 * 14) return `Updated ${Math.round(m / 1440)}d ago`;
  return `Updated ${dayOf(d)}`;
}

/** A date form a reader may pick in Preferences, past the relative one the pages draw. */
export type DateForm = 'month' | 'year' | 'day';

/**
 * An instant, or a calendar day (YYYY-MM-DD, which keeps the day it names),
 * in the form a reader picked, on the zone's wall clock: Nov 28, 2:05 PM;
 * 2026-11-28 14:05; 28 Nov 2026, 2:05 PM. The month form names the year
 * only when it is not this one.
 */
export function formText(at: string, form: DateForm, h24: boolean, today: string = dayOf()): string {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(at);
  const w = new Date(dateOnly ? dayMs(at) : read(ms(at)).wall);
  const [y, m, d] = [w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate()];
  const day = form === 'year' ? `${y}-${pad(m + 1)}-${pad(d)}` : form === 'day' ? `${d} ${MONTHS[m]} ${y}` : `${MONTHS[m]} ${d}${String(y) === today.slice(0, 4) ? '' : `, ${y}`}`;
  if (dateOnly) return day;
  const h = w.getUTCHours();
  const clock = h24 ? `${pad(h)}:${pad(w.getUTCMinutes())}` : `${h % 12 || 12}:${pad(w.getUTCMinutes())} ${h < 12 ? 'AM' : 'PM'}`;
  return `${day}${form === 'year' ? ' ' : ', '}${clock}`;
}
