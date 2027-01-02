/**
 * Working time (VAN-3155 point 16): the one place that says which minutes
 * the organization works, for anything that promises or counts working
 * hours. A working day is a weekday that expects hours, less the days off
 * of the connected time system's calendar, and runs from the hour the
 * organization's time settings name to the hour they name, by the hub's
 * clock. With no time system, every weekday that expects hours is worked.
 */
import { once } from '../load/loader.ts';
import { maybe, type Db } from '../db/db.ts';
import { dayOf, instantOf } from '../day.ts';
import { expectedOn, timeSetting, type TimeSetting } from './settings.ts';

const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;
/** How far ahead working time is looked for: past it, the organization works no day at all. */
const AHEAD_DAYS = 366 * 10;

/** When a day is worked, as its first and last instant; none for a day off. */
type Span = readonly [from: number, to: number];

export class WorkCalendar {
  private readonly spans = new Map<string, Span | null>();
  private readonly off: ReadonlySet<string>;

  constructor(private readonly setting: TimeSetting, daysOff: readonly string[] = []) {
    this.off = new Set(daysOff);
  }

  /** The hours of one full working day. */
  get dayHours(): number {
    return (minutes(this.setting.workday.to) - minutes(this.setting.workday.from)) / 60;
  }

  private span(day: string): Span | null {
    const held = this.spans.get(day);
    if (held !== undefined) return held;
    const at = Date.parse(`${day}T00:00:00Z`);
    const { from, to } = this.setting.workday;
    const span: Span | null = expectedOn(this.setting, day) > 0 && !this.off.has(day) ? [+instantOf(at + minutes(from) * 60_000), +instantOf(at + minutes(to) * 60_000)] : null;
    this.spans.set(day, span);
    return span;
  }

  /** Whether a day is worked at all. */
  works(day: string): boolean {
    return this.span(day) !== null;
  }

  /** The working time between two instants, in milliseconds. */
  between(from: number, to: number): number {
    let n = 0;
    if (to <= from) return n;
    const last = dayOf(to);
    for (let day = dayOf(from); day <= last; day = next(day)) {
      const span = this.span(day);
      if (span) n += Math.max(0, Math.min(to, span[1]) - Math.max(from, span[0]));
    }
    return n;
  }

  /** The instant this much working time has passed since `from`; none when the organization works no such day. */
  after(from: number, ms: number): number | undefined {
    let left = ms;
    let day = dayOf(from);
    for (let i = 0; i < AHEAD_DAYS; i++, day = next(day)) {
      const span = this.span(day);
      if (!span) continue;
      const start = Math.max(from, span[0]);
      const free = span[1] - start;
      if (free <= 0) continue;
      if (left <= free) return start + left;
      left -= free;
    }
    return undefined;
  }
}

const minutes = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
const next = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

/** The organization's days off, as its time system keeps them. Where that keeps several calendars, they are those of the one most of its people work by. */
export function organizationDaysOff(db: Db, orgId: string): Promise<readonly string[]> {
  return once(`work-days-off\n${orgId}`, ['time_calendars', 'time_people'], async () => {
    const calendar = await maybe<{ non_working: string[] }>(
      db,
      `select c.non_working from time_calendars c where c.org_id = $1
        order by (select count(*) from time_people tp where tp.org_id = c.org_id and tp.source_id = c.source_id and tp.calendar = c.id) desc, c.source_id, c.id limit 1`,
      [orgId],
    );
    return calendar?.non_working ?? [];
  });
}

/** The organization's working time as it stands now. */
export function workCalendar(db: Db, orgId: string): Promise<WorkCalendar> {
  return once(`work-calendar\n${orgId}`, ['orgs', 'time_calendars', 'time_people'], async () => {
    const [setting, off] = await Promise.all([timeSetting(db, orgId), organizationDaysOff(db, orgId)]);
    return new WorkCalendar(setting, off);
  });
}

/** Working time as a person reads it: 45m, 3h 20m, 2d 1h, where a day is one of the organization's working days. */
export function workingText(ms: number, dayHours: number): string {
  const all = Math.max(1, Math.round(ms / 60_000));
  const perDay = Math.round(dayHours * 60);
  const days = Math.floor(all / perDay);
  const hours = Math.floor((all - days * perDay) / 60);
  const mins = all - days * perDay - hours * 60;
  if (days) return hours ? `${days}d ${hours}h` : `${days}d`;
  return hours ? (mins ? `${hours}h ${mins}m` : `${hours}h`) : `${mins}m`;
}
