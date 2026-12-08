// upstream: t3code sidebar.snooze@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * Snoozing a conversation until later, from T3's settled and snooze logic.
 * A snoozed conversation leaves the list until its time, or until it raises
 * its hand: a new question for the person, or a failure, after the snooze.
 * Finished turns never wake it, so a long piece of work stays out of the way.
 * The menu offers the presets soonest first, one row per minute, then a time
 * the person picks, and Indefinitely.
 */
import type { ConversationState } from '../../../../hub/src/sprout/contract.ts';

export interface SnoozeShell {
  readonly state: ConversationState;
  /** Its state last changed. */
  readonly stateAt?: string | undefined;
  readonly snoozedUntil?: string | undefined;
  readonly snoozedAt?: string | undefined;
}

/** A hand raised after the snooze: waiting on the person, or failed, since then. A wait snoozed already means ask me later. */
function raisedHandWhileSnoozed(shell: SnoozeShell): boolean {
  if (shell.state !== 'waiting' && shell.state !== 'failed') return false;
  if (shell.snoozedAt === undefined || shell.stateAt === undefined) return true;
  const raised = Date.parse(shell.stateAt);
  const snoozed = Date.parse(shell.snoozedAt);
  return Number.isNaN(raised) || Number.isNaN(snoozed) || raised > snoozed;
}

export function effectiveSnoozed(shell: SnoozeShell, options: { readonly now: string }): boolean {
  if (shell.snoozedUntil === undefined) return false;
  const wakeAtMs = Date.parse(shell.snoozedUntil);
  if (Number.isNaN(wakeAtMs)) return false;
  if (wakeAtMs <= Date.parse(options.now)) return false;
  return !raisedHandWhileSnoozed(shell);
}

/** When a snoozed conversation woke: when it raised its hand, or its time came; none while it sleeps. */
export function wokeAt(shell: SnoozeShell, options: { readonly now: string }): string | null {
  if (shell.snoozedUntil === undefined) return null;
  const wakeAtMs = Date.parse(shell.snoozedUntil);
  if (Number.isNaN(wakeAtMs)) return null;
  // An early wake stays the time it woke even after the set time passes.
  if (raisedHandWhileSnoozed(shell)) return shell.stateAt ?? shell.snoozedAt ?? null;
  return wakeAtMs <= Date.parse(options.now) ? shell.snoozedUntil : null;
}

const HOUR_MS = 60 * 60 * 1_000;

const WEEKDAY_INDEX = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 } as const;
type Weekday = keyof typeof WEEKDAY_INDEX;

export type SnoozePresetSetting = { readonly kind: 'after'; readonly minutes: number } | { readonly kind: 'at'; readonly day: 'today' | 'tomorrow' | Weekday; readonly time: string };

export const DEFAULT_SNOOZE_PRESETS: ReadonlyArray<SnoozePresetSetting> = [
  { kind: 'after', minutes: 60 },
  { kind: 'after', minutes: 180 },
  { kind: 'at', day: 'today', time: '18:00' },
  { kind: 'at', day: 'tomorrow', time: '09:00' },
  { kind: 'at', day: 'monday', time: '09:00' },
];

/** A wake so far out it never comes; the conversation stays snoozed until woken by hand. */
export const INDEFINITE_SNOOZE_UNTIL = '9999-12-31T23:59:59.000Z';

export function isIndefiniteSnooze(snoozedUntil: string): boolean {
  return Date.parse(snoozedUntil) >= Date.parse(INDEFINITE_SNOOZE_UNTIL);
}

export interface SnoozePreset {
  readonly id: string;
  readonly label: string;
  readonly whenLabel: string;
  readonly snoozedUntil: string;
}

export interface SnoozePresetOptions {
  readonly presets?: ReadonlyArray<SnoozePresetSetting>;
  readonly formatTime?: (date: Date) => string;
  readonly locale?: string | undefined;
}

let timeOfDayFormat: Intl.DateTimeFormat | undefined;
function snoozeTimeOfDayLabel(date: Date): string {
  timeOfDayFormat ??= new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
  return timeOfDayFormat.format(date);
}

// A calendar day, not 24 hours: a day that springs forward is 23 hours long.
function addSnoozeDays(base: Date, days: number): Date {
  const next = new Date(base.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

const count = (n: number, one: string, many: string): string => `In ${n} ${n === 1 ? one : many}`;

/** "In 3 hours", "In 90 minutes", "In 2 days": the largest unit that divides evenly. */
function snoozeDurationLabel(minutes: number): string {
  if (minutes % (24 * 60) === 0) return count(minutes / (24 * 60), 'day', 'days');
  if (minutes % 60 === 0) return count(minutes / 60, 'hour', 'hours');
  return count(minutes, 'minute', 'minutes');
}

const title = (day: Weekday): string => day.charAt(0).toUpperCase() + day.slice(1);

function snoozePresetDaysAhead(setting: Extract<SnoozePresetSetting, { kind: 'at' }>, now: Date): number {
  if (setting.day === 'today') return 0;
  if (setting.day === 'tomorrow') return 1;
  return (WEEKDAY_INDEX[setting.day] - now.getDay() + 7) % 7 || 7;
}

/** Labels follow the actual day gap, so a Monday option on a Sunday reads "Tomorrow". */
function snoozePresetLabel(setting: SnoozePresetSetting, daysAhead: number): string {
  if (setting.kind === 'after') return snoozeDurationLabel(setting.minutes);
  if (daysAhead === 0) {
    const hour = Number(setting.time.slice(0, 2));
    return hour < 12 ? 'This morning' : hour < 17 ? 'This afternoon' : 'This evening';
  }
  if (daysAhead === 1) return 'Tomorrow';
  if (setting.day === 'monday') return 'Next week';
  if (setting.day === 'today' || setting.day === 'tomorrow') return '';
  return daysAhead === 7 ? `Next ${title(setting.day)}` : title(setting.day);
}

export function snoozePresetId(setting: SnoozePresetSetting): string {
  return setting.kind === 'after' ? `after:${setting.minutes}` : `at:${setting.day}:${setting.time}`;
}

export function resolveSnoozePreset(setting: SnoozePresetSetting, now: Date, formatTime: (date: Date) => string = snoozeTimeOfDayLabel, locale?: string): SnoozePreset | null {
  let wake: Date;
  let daysAhead = 0;
  if (setting.kind === 'after') {
    wake = new Date(now.getTime() + setting.minutes * 60_000);
  } else {
    daysAhead = snoozePresetDaysAhead(setting, now);
    wake = addSnoozeDays(now, daysAhead);
    wake.setHours(Number(setting.time.slice(0, 2)), Number(setting.time.slice(3)), 0, 0);
    // A today option whose time has passed is left out until tomorrow.
    if (wake.getTime() <= now.getTime()) return null;
  }
  const label = snoozePresetLabel(setting, daysAhead);
  // Durations and "Next week" don't name the wake day, so a wake on another day shows it.
  const labelNamesDay = setting.kind === 'at' && !(daysAhead > 1 && setting.day === 'monday');
  const time = formatTime(wake);
  return {
    id: snoozePresetId(setting),
    label,
    whenLabel: labelNamesDay || wake.toDateString() === now.toDateString() ? time : `${wake.toLocaleDateString(locale, { weekday: 'short' })} ${time}`,
    snoozedUntil: wake.toISOString(),
  };
}

/** The snooze menu: soonest first, one row per wake minute, then Indefinitely. */
export function resolveSnoozePresets(now: Date, options: SnoozePresetOptions = {}): ReadonlyArray<SnoozePreset> {
  // By minute, so a duration (which keeps the clock's seconds) and a set time in the same minute tie.
  const wakeMinute = (preset: SnoozePreset) => Math.floor(Date.parse(preset.snoozedUntil) / 60_000);
  const seen = new Set<number>();
  return (options.presets ?? DEFAULT_SNOOZE_PRESETS)
    .flatMap((setting) => resolveSnoozePreset(setting, now, options.formatTime, options.locale) ?? [])
    .sort((a, b) => wakeMinute(a) - wakeMinute(b))
    .filter((preset) => {
      if (seen.has(wakeMinute(preset))) return false;
      seen.add(wakeMinute(preset));
      return true;
    })
    .concat({ id: 'indefinite', label: 'Indefinitely', whenLabel: '', snoozedUntil: INDEFINITE_SNOOZE_UNTIL });
}

/**
 * A menu choice as picked. A duration starts again from the moment it is
 * picked. A set time keeps the wake the menu showed, unless that has passed.
 */
export function pickSnoozePreset(input: { readonly shown: ReadonlyArray<SnoozePreset>; readonly id: string; readonly now: Date; readonly presets?: ReadonlyArray<SnoozePresetSetting>; readonly formatTime?: (date: Date) => string; readonly locale?: string | undefined }): SnoozePreset | undefined {
  const original = input.shown.find((preset) => preset.id === input.id);
  const ahead = original && Date.parse(original.snoozedUntil) > input.now.getTime() ? original : undefined;
  const setting = (input.presets ?? DEFAULT_SNOOZE_PRESETS).find((candidate) => candidate.kind === 'after' && snoozePresetId(candidate) === input.id);
  return (setting && resolveSnoozePreset(setting, input.now, input.formatTime, input.locale)) ?? ahead;
}

/** How long until a snoozed conversation wakes, in the fewest characters: 45m, 3h, 2d, or ∞. */
export function snoozeWakeLabel(snoozedUntil: string, options: { readonly now: string }): string {
  if (isIndefiniteSnooze(snoozedUntil)) return '∞';
  const wakeMs = Date.parse(snoozedUntil);
  const nowMs = Date.parse(options.now);
  if (Number.isNaN(wakeMs) || Number.isNaN(nowMs) || wakeMs <= nowMs) return 'now';
  // Clock minutes: callers pass a minute-floored or live `now`, and durations keep seconds.
  const minutes = Math.max(1, Math.floor(wakeMs / 60_000) - Math.floor(nowMs / 60_000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.ceil(minutes / 60)}h`;
  return `${Math.ceil(minutes / (24 * 60))}d`;
}

export type CustomSnoozeInput = { readonly mode: 'date'; readonly date: string; readonly time: string } | { readonly mode: 'duration'; readonly amount: string; readonly unit: 'minutes' | 'hours' | 'days' };

/** The wake a person typed, or none when it is not a time ahead. */
export function resolveCustomSnooze(input: CustomSnoozeInput, now: Date): string | null {
  let wake: Date;
  if (input.mode === 'duration') {
    const amount = Number(input.amount);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const unitMs = { minutes: 60_000, hours: HOUR_MS, days: 24 * HOUR_MS }[input.unit];
    wake = new Date(now.getTime() + amount * unitMs);
  } else {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.time)) return null;
    wake = new Date(`${input.date}T${input.time}:00`);
    // A rolled-over date, or a local time a clock change skips, is no time at all.
    if (localSnoozeDate(wake) !== input.date || localSnoozeTime(wake) !== input.time) return null;
  }
  return Number.isFinite(wake.getTime()) && wake.getTime() > now.getTime() ? wake.toISOString() : null;
}

export function localSnoozeDate(date: Date): string {
  return `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function localSnoozeTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** Whether a woken conversation woke after the person last saw it. A turn that ended after the visit counts as seen: they watched it end. */
export function isWokeUnseen(input: { readonly wokeAt: string | null; readonly settled: boolean; readonly visitedAt: string | undefined; readonly endedAt: string | undefined }): boolean {
  if (input.wokeAt === null || input.settled) return false;
  const wokeAtMs = Date.parse(input.wokeAt);
  if (Number.isNaN(wokeAtMs)) return false;
  const seenAt = [input.visitedAt, input.endedAt].map((value) => (value ? Date.parse(value) : NaN)).filter((ms) => !Number.isNaN(ms));
  return seenAt.every((ms) => ms < wokeAtMs);
}
