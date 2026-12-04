/**
 * What a time system's push carries (VAN-3097): whole periods of hours,
 * planned hours, and each project's labor cost by month, with the people,
 * charge lines, and calendars they name. A leaf with no imports of the
 * package's own, so the batch schema may load it first.
 */
import { z } from 'zod';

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

export const TimePeriodSchema = z.object({ from: Day, to: Day.describe('The day after the last') }).strict();

export const TimeSchema = z
  .object({
    system: z.string().min(1).max(50).describe('The time system, such as netsuite'),
    periods: z.array(TimePeriodSchema).min(1).max(24).describe('The whole periods this push replaces'),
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
export type Time = z.output<typeof TimeSchema>;
export type TimeInput = z.input<typeof TimeSchema>;
