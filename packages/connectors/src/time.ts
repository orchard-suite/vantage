/**
 * The time system connector interface (VAN-3097). A time system is read
 * only, a period at a time: each push carries whole periods, and the hub
 * replaces everything it held for those periods with what the push says.
 * One push holds a period's hours by person, charge line, and day, its
 * planned hours, each project's labor cost by month as the time system
 * computes it, and the people, charge lines, and working calendars the
 * rows name. No rate and no cost by person ever leaves the time system:
 * the schema has no place for one.
 *
 * A time system is one `TimeSource`: it reads one period. `timeConnector`
 * turns it into a connector that reads the months its config asks for, one
 * push a month, newest last.
 */
import { z } from 'zod';
import { batchWarnings, type Batch } from './batch.ts';
import type { Connector, ConnectorContext } from './connector.ts';

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a day is YYYY-MM-DD');
const Month = z.string().regex(/^\d{4}-\d{2}$/, 'a month is YYYY-MM');
const Id = z.string().min(1).max(200);

/** The most rows of one kind a push carries. */
export const TIME_ROWS_MAX = 50_000;

export const TimePersonSchema = z
  .object({
    id: Id.describe("The time system's id for the person"),
    name: z.string().min(1).max(300),
    email: z.string().max(300).optional().describe('Their work email, which matches them to a person in the hub when the catalog does not'),
    calendar: Id.optional().describe('The working calendar they keep'),
    active: z.boolean().default(true),
  })
  .strict();

export const ChargeLineSchema = z
  .object({
    id: Id.describe('Stable within the source: the project, task, and service item it charges'),
    project: Id.describe("The project's internal id"),
    projectId: z.string().min(1).max(200).describe("The project's id as people name it, such as PRJ-1042"),
    projectName: z.string().max(300).optional(),
    task: Id.optional().describe("The project task's id"),
    taskName: z.string().max(300).optional(),
    taskCode: z.string().max(200).optional(),
    serviceItem: z.string().max(300).optional(),
  })
  .strict();

export const CalendarSchema = z
  .object({
    id: Id,
    name: z.string().max(300).optional(),
    hoursPerDay: z.number().min(0).max(24).describe('Hours in each working day'),
    workdays: z.array(z.number().int().min(0).max(6)).max(7).describe('The working weekdays, 0 Sunday to 6 Saturday'),
    nonWorking: z.array(Day).max(1000).default([]).describe('Days off the calendar names, such as holidays'),
  })
  .strict();

export const HoursSchema = z.object({ person: Id, line: Id, day: Day, hours: z.number().min(0).max(24 * 31) }).strict();

export const LaborCostSchema = z
  .object({
    project: Id.describe("The project's internal id"),
    month: Month,
    amount: z.number().describe("The project's labor cost that month, as the time system computes it"),
    currency: z.string().regex(/^[A-Z]{3}$/),
  })
  .strict();

/** The organization's expected hours: what a working day holds for a person with no calendar, and the least any working day holds. */
export const ExpectedSchema = z
  .object({
    hoursPerDay: z.number().min(0).max(24).default(8).describe('Hours a working day holds; a calendar that names fewer is read as this many'),
    workdays: z.array(z.number().int().min(0).max(6)).max(7).default([1, 2, 3, 4, 5]).describe('The working weekdays for a person with no calendar, 0 Sunday to 6 Saturday'),
  })
  .strict();

export const TimePeriodSchema = z.object({ from: Day, to: Day.describe('The day after the last') }).strict();

export const TimeSchema = z
  .object({
    system: z.string().min(1).max(50).describe('The time system, such as netsuite'),
    periods: z.array(TimePeriodSchema).min(1).max(24).describe('The whole periods this push replaces'),
    expected: ExpectedSchema.default({ hoursPerDay: 8, workdays: [1, 2, 3, 4, 5] }),
    people: z.array(TimePersonSchema).max(TIME_ROWS_MAX).default([]),
    lines: z.array(ChargeLineSchema).max(TIME_ROWS_MAX).default([]),
    calendars: z.array(CalendarSchema).max(500).default([]),
    hours: z.array(HoursSchema).max(TIME_ROWS_MAX).default([]).describe('Hours charged, summed by person, charge line, and day'),
    planned: z.array(HoursSchema).max(TIME_ROWS_MAX).default([]).describe('Hours planned, by person, charge line, and day'),
    labor: z.array(LaborCostSchema).max(TIME_ROWS_MAX).default([]).describe("Each project's labor cost by month, for the months the periods cover"),
  })
  .strict();

export type TimePerson = z.output<typeof TimePersonSchema>;
export type ChargeLine = z.output<typeof ChargeLineSchema>;
export type Calendar = z.output<typeof CalendarSchema>;
export type Hours = z.output<typeof HoursSchema>;
export type LaborCost = z.output<typeof LaborCostSchema>;
export type TimePeriod = z.output<typeof TimePeriodSchema>;
export type Expected = z.output<typeof ExpectedSchema>;
export type Time = z.output<typeof TimeSchema>;
export type TimeInput = z.input<typeof TimeSchema>;

/** One time system: what it reads for one period. */
export interface TimeSource<C> {
  readonly id: string;
  readonly configSchema: z.ZodType<C>;
  /** Everything the period holds; the connector checks it against TimeSchema before it leaves. */
  read(ctx: ConnectorContext<C>, period: TimePeriod): Promise<Omit<TimeInput, 'system' | 'periods' | 'expected'> & { readonly warnings?: readonly string[] }>;
}

/** What every time connector's config carries beside its own. */
export interface TimeWindow {
  /** How many months back to read, the month under way among them. */
  readonly months: number;
  /** The organization's expected hours, sent with every push. */
  readonly expected: Expected;
}

const DAY_MS = 86_400_000;

/** The months to read, oldest first, as periods: the month under way and the `months - 1` before it. */
export function monthsBack(now: Date, months: number): TimePeriod[] {
  const out: TimePeriod[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
    out.push({ from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) });
  }
  return out;
}

/** The days of a period, each as YYYY-MM-DD. */
export function daysOf(p: TimePeriod): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${p.from}T00:00:00Z`); t < Date.parse(`${p.to}T00:00:00Z`); t += DAY_MS) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** A connector that reads a time source a month at a time, one push a month. */
export function timeConnector<C extends TimeWindow>(source: TimeSource<C>): Connector<C> {
  return {
    id: source.id,
    configSchema: source.configSchema,
    async *discover(ctx: ConnectorContext<C>): AsyncIterable<Batch> {
      for (const period of monthsBack(ctx.now(), ctx.config.months)) {
        const { warnings, ...read } = await source.read(ctx, period);
        const time = TimeSchema.parse({ ...read, system: source.id, periods: [period], expected: ctx.config.expected });
        ctx.log.info('time period read', { from: period.from, people: time.people.length, lines: time.lines.length, hours: time.hours.length, planned: time.planned.length, labor: time.labor.length });
        yield { source: source.id, observed: ctx.now().toISOString(), partial: true, entities: [], relations: [], time, ...(warnings?.length ? { warnings: batchWarnings(warnings) } : {}) };
      }
    },
  };
}
