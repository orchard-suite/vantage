// upstream: t3code timeline.messages@04b3b6b2b9f200239a4b6a443add5031b71d4613
/**
 * How the chat writes a time: a message's time of day, led by its day when
 * that is not today, the full date its tooltip gives, and a length of time
 * as a person says it. A time reads in the reader's own zone and locale
 * unless a zone is named.
 */

// A formatter keeps the default zone it was built in, so default-zone formatters run in UTC
// on the wall-clock time, which Date reads from the current zone.
function wallClockAsUtc(date: Date): Date {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
}

const timeFormatters = new Map<string, Intl.DateTimeFormat>();

function timeFormatter(timeZone = 'UTC'): Intl.DateTimeFormat {
  let formatter = timeFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone });
    timeFormatters.set(timeZone, formatter);
  }
  return formatter;
}

function formatTime(date: Date, timeZone?: string): string {
  return timeZone ? timeFormatter(timeZone).format(date) : timeFormatter().format(wallClockAsUtc(date));
}

export function parseTimestampDate(isoDate: string): Date | null {
  const date = new Date(isoDate);
  return Number.isNaN(date.getTime()) ? null : date;
}

const monthNameFormatter = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });

function ordinalSuffix(day: number): string {
  const lastTwo = day % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return 'th';
  switch (day % 10) {
    case 1:
      return 'st';
    case 2:
      return 'nd';
    case 3:
      return 'rd';
    default:
      return 'th';
  }
}

/** A time in full, for the tooltip on a short one: `2:05 PM, 5th December 2026`. */
export function formatChatTimestampTooltip(isoDate: string): string {
  const date = parseTimestampDate(isoDate);
  if (!date) return '';
  const day = date.getDate();
  return `${formatTime(date)}, ${day}${ordinalSuffix(day)} ${monthNameFormatter.format(wallClockAsUtc(date))} ${date.getFullYear()}`;
}

const numericDateOptions: Intl.DateTimeFormatOptions = { month: 'numeric', day: 'numeric' };
const numericDateWithYearOptions: Intl.DateTimeFormatOptions = { ...numericDateOptions, year: 'numeric' };
const numericDateFormatter = new Intl.DateTimeFormat(undefined, { ...numericDateOptions, timeZone: 'UTC' });
const numericDateWithYearFormatter = new Intl.DateTimeFormat(undefined, { ...numericDateWithYearOptions, timeZone: 'UTC' });

interface CalendarDay {
  year: number;
  /** Days since the epoch, so differences are whole days across DST shifts. */
  index: number;
}

function calendarDay(date: Date, timeZone: string | undefined): CalendarDay {
  if (!timeZone) {
    const year = date.getFullYear();
    return { year, index: Date.UTC(year, date.getMonth(), date.getDate()) / 86_400_000 };
  }
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((entry) => entry.type === type)?.value);
  const year = part('year');
  return { year, index: Date.UTC(year, part('month') - 1, part('day')) / 86_400_000 };
}

function formatNumericDate(date: Date, sameYear: boolean, timeZone: string | undefined): string {
  if (!timeZone) return (sameYear ? numericDateFormatter : numericDateWithYearFormatter).format(wallClockAsUtc(date));
  return new Intl.DateTimeFormat(undefined, { ...(sameYear ? numericDateOptions : numericDateWithYearOptions), timeZone }).format(date);
}

/** A time of day, led by its day when that is not today: `2:05 PM`, `yesterday at 2:05 PM`, `12/3 2:05 PM`. `timeZone` overrides the reader's own. */
export function formatDayAwareTimestamp(isoDate: string, nowMs: number = Date.now(), timeZone?: string): string {
  const date = parseTimestampDate(isoDate);
  if (!date) return '';
  const time = formatTime(date, timeZone);

  const today = calendarDay(new Date(nowMs), timeZone);
  const messageDay = calendarDay(date, timeZone);
  const dayDiff = today.index - messageDay.index;

  if (dayDiff <= 0) return time;
  if (dayDiff === 1) return `yesterday at ${time}`;
  return `${formatNumericDate(date, messageDay.year === today.year, timeZone)} ${time}`;
}

/** A length of time as a person says it: `300ms`, `4.2s`, `22s`, `1m 5s`, `2h 3m 0s`. */
export function formatDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs < 0) return '0ms';
  if (durationMs < 1_000) return `${Math.max(1, Math.round(durationMs))}ms`;
  if (durationMs < 10_000) return `${Math.round(durationMs / 100) / 10}s`;
  const totalSeconds = Math.round(durationMs / 1_000);
  // Choose the unit after rounding so 59.5 seconds never renders as "60s".
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  if (hours === 0) return `${minutes}m ${seconds}s`;
  if (minutes > 0) return `${hours}h ${minutes}m ${seconds}s`;
  return seconds > 0 ? `${hours}h ${seconds}s` : `${hours}h`;
}

/** How long something that started at `startIso` has run, in whole seconds: what a running timer shows. */
export function formatWorkingTimer(startIso: string, nowMs: number = Date.now()): string {
  const startedAtMs = Date.parse(startIso);
  if (!Number.isFinite(startedAtMs)) return '0s';
  const elapsedSeconds = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  return elapsedSeconds < 60 ? `${elapsedSeconds}s` : formatDuration(elapsedSeconds * 1_000);
}
