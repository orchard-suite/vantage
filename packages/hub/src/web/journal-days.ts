/**
 * The Journal's calendar words and its pulse (VAN-3083), pure so the app
 * draws them: the day before and after, the month before and after, a day's
 * long name, the days of a month, a write's place in its day, the sittings
 * a day was written in, and a link on the tab.
 */

export const MONTH = /^\d{4}-\d{2}$/;

/** The day `days` from `day`, both YYYY-MM-DD. */
export const shiftDay = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The month `by` from `month`, both YYYY-MM. */
export function shiftMonth(month: string, by: number): string {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

/** A day as people say it: Friday, December 5, 2026. */
export const longDay = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** A month as people say it: December 2026. */
export const longMonth = (month: string): string => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** A link on a space's Journal tab. */
export const journalHref = (slug: string, params: Readonly<Record<string, string>> = {}): string => `/w/${encodeURIComponent(slug)}?${new URLSearchParams({ tab: 'journal', ...params }).toString()}`;

/** A write to a day, as its pulse reads it: who wrote it, the estate day and minute it was made, and the day's size after it. */
export interface JournalWrite {
  readonly writer: string;
  /** The day the write was made, YYYY-MM-DD, which is the page's own day or one after it. */
  readonly on: string;
  /** Minutes from that day's midnight. */
  readonly minute: number;
  readonly size: number;
}

/** The days of a month, YYYY-MM-DD, first to last. */
export function monthDays(month: string): string[] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/** The day of the week of a day, 0 for Sunday. */
export const weekday = (day: string): number => new Date(`${day}T12:00:00Z`).getUTCDay();

/** A day's short weekday: Fri. */
export const shortWeekday = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });

/** A day as a hover says it: Mon, Dec 7. */
export const shortDay = (day: string): string => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Hours from the page's midnight to a write, so a write the next morning reads past 24. */
export const hourOf = (w: Pick<JournalWrite, 'on' | 'minute'>, day: string): number => (Date.parse(w.on) - Date.parse(day)) / 3_600_000 + w.minute / 60;

/** A minute of the day on the reader's clock: 6:47 AM, or 06:47. */
export function clockText(minute: number, h24: boolean): string {
  const h = Math.floor(minute / 60) % 24;
  const m = String(minute % 60).padStart(2, '0');
  return h24 ? `${String(h).padStart(2, '0')}:${m}` : `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The longest gap between two writes by one writer that still reads as one sitting, in hours. */
const SITTING_GAP = 0.5;

/** Writes by one writer close in time, newest first: each with its first and last write and how much it changed the day. */
export interface Sitting<W extends JournalWrite> {
  readonly writer: string;
  /** The sitting's writes, oldest first. */
  readonly writes: readonly W[];
  /** Bytes the sitting added, or took away when below zero. */
  readonly change: number;
}

/** A day's writes, newest first as the store lists them, gathered into sittings, newest first. */
export function sittings<W extends JournalWrite>(newestFirst: readonly W[], day: string): Sitting<W>[] {
  const out: { writer: string; writes: W[]; before: number }[] = [];
  let before = 0;
  for (const w of [...newestFirst].reverse()) {
    const last = out[out.length - 1];
    const lastWrite = last?.writes[last.writes.length - 1];
    if (last && lastWrite && last.writer === w.writer && hourOf(w, day) - hourOf(lastWrite, day) <= SITTING_GAP) last.writes.push(w);
    else out.push({ writer: w.writer, writes: [w], before });
    before = w.size;
  }
  return out.map((x) => ({ writer: x.writer, writes: x.writes, change: x.writes[x.writes.length - 1]!.size - x.before })).reverse();
}

/** A day's writers in the order they first wrote, so each keeps its color down the page. */
export function writersOf(newestFirst: readonly JournalWrite[]): string[] {
  return [...new Set([...newestFirst].reverse().map((w) => w.writer))];
}
