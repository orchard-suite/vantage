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
import type { z } from 'zod';
import { TimeSchema, type TimePeriod, type TimeInput } from './time-schema.ts';
import { batchWarnings, type Batch } from './batch.ts';
import type { Connector, ConnectorContext } from './connector.ts';


/** One time system: what it reads for one period. */
export interface TimeSource<C> {
  readonly id: string;
  readonly configSchema: z.ZodType<C>;
  /** Everything the period holds; the connector checks it against TimeSchema before it leaves. */
  read(ctx: ConnectorContext<C>, period: TimePeriod): Promise<Omit<TimeInput, 'system' | 'periods'> & { readonly warnings?: readonly string[] }>;
}

/** What every time connector's config carries beside its own. */
export interface TimeWindow {
  /** How many months back to read, the month under way among them. */
  readonly months: number;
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
        const time = TimeSchema.parse({ ...read, system: source.id, periods: [period] });
        ctx.log.info('time period read', { from: period.from, people: time.people.length, lines: time.lines.length, hours: time.hours.length, planned: time.planned.length, labor: time.labor.length });
        yield { source: source.id, observed: ctx.now().toISOString(), partial: true, entities: [], relations: [], time, ...(warnings?.length ? { warnings: batchWarnings(warnings) } : {}) };
      }
    },
  };
}
