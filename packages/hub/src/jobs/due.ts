/**
 * What the clock will run for a person in the rest of a day: each job on a
 * schedule, on times they picked, or on their night, that runs for them or
 * for a space they own, at the next minute it comes due. Only a job that
 * made a page of late is told, since one that rarely makes anything would
 * promise what does not come.
 */
import type { Db } from '../db/db.ts';
import { clockIn } from '../day.ts';
import { nextFire } from '../worker/cron.ts';
import { workdayAt, zoneOf } from './fire.ts';
import { periodsOf, timesOf, type Values } from './fit.ts';
import { isOn, liveInstalls, type Install } from './install.ts';

/** A job made something of late when it did within this many days. */
const LATELY_DAYS = 14;
const MINUTE = 60_000;

export interface DueJob {
  readonly install: string;
  readonly template: string;
  /** The space it runs for, by name; null for the person's own job. */
  readonly space: string | null;
  readonly at: Date;
}

/** The next minute after `after` that a zone's clock reads `clock`; none on the night the clock skips it. */
export function nextClock(zone: string, clock: string, after: Date): Date | undefined {
  const mins = (c: string): number => Number(c.slice(0, 2)) * 60 + Number(c.slice(3));
  const from = Math.floor(after.getTime() / MINUTE) * MINUTE;
  const ahead = (mins(clock) - mins(clockIn(zone, from).clock) + 1440) % 1440 || 1440;
  return [ahead, ahead - 60, ahead + 60].filter((m) => m > 0).map((m) => new Date(from + m * MINUTE)).find((d) => clockIn(zone, d).clock === clock);
}

/** The crons picks come due on, their clock times on a workday alone. */
const cronsOf = (i: Install, values: Values | undefined, workday: boolean): string[] => [
  ...(workday ? timesOf(i.options, values).map((c) => `${Number(c.slice(3))} ${Number(c.slice(0, 2))} * * *`) : []),
  ...periodsOf(i.options, values),
];

/** The jobs due for a person after `from` and before `to`, soonest first, each once. */
export async function dueBetween(db: Db, orgId: string, person: string, from: Date, to: Date): Promise<DueJob[]> {
  if (from >= to) return [];
  const timed = (await liveInstalls(db, orgId)).filter((i) => i.trigger.on === 'schedule' || i.trigger.on === 'times' || i.trigger.on === 'nightly');
  if (!timed.length) return [];
  const owned = new Map((await db.query<{ id: string; name: string }>('select id, name from workspaces where org_id = $1 and owner_user_id = $2 and disabled_at is null', [orgId, person])).map((r) => [r.id, r.name]));
  const mine = timed.filter((i) => (i.mode === 'personal' ? isOn(i, person) : i.mode === 'workspace' && isOn(i) && owned.has(i.workspaceId)));
  if (!mine.length) return [];
  const ids = mine.map((i) => i.id);
  const [made, workday, zone] = await Promise.all([
    db.query<{ id: string }>(
      `select install_id as id from job_acts where org_id = $1 and install_id = any($2::text[]) and kind = 'made' and at > now() - make_interval(days => $3)
       union select install_id from job_fires where install_id = any($2::text[]) and report is not null and at > now() - make_interval(days => $3)`,
      [orgId, ids, LATELY_DAYS],
    ),
    workdayAt(db, orgId, from),
    zoneOf(db, person),
  ]);
  const makes = new Set(made.map((r) => r.id));
  const nextOf = (i: Install): Date | undefined => {
    const t = i.trigger;
    if (t.on === 'nightly') return nextClock(zone, t.at, from);
    const values = i.mode === 'workspace' ? i.values : i.people.find((x) => x.user === person)?.values;
    const crons = t.on === 'schedule' ? [t.cron] : cronsOf(i, values, workday);
    return crons.flatMap((c) => nextFire(c, from) ?? []).sort((a, b) => a.getTime() - b.getTime())[0];
  };
  return mine
    .filter((i) => makes.has(i.id))
    .flatMap((i): DueJob[] => {
      const at = nextOf(i);
      return at && at < to ? [{ install: i.id, template: i.template, space: i.mode === 'workspace' ? (owned.get(i.workspaceId) ?? null) : null, at }] : [];
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}
