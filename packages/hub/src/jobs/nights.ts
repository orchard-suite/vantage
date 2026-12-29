/**
 * The nights a job that runs every night still owes its person. A run
 * closes one day, so a night the hub was down, a hold kept back, or a run
 * failed would leave that day open for good: tonight's fire is followed by
 * one for each of those days, oldest first.
 */
import type { Db } from '../db/db.ts';
import type { Install } from './install.ts';
import { clockIn } from '../day.ts';
import { runStand, unrun } from './run-state.ts';

/** How many days back a missed night is still run. */
export const NIGHTS_BACK = 7;

/** The day `n` days before a calendar day. */
export function dayBefore(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/** The days before tonight, since the job was turned on for the person, that no run closed or is closing. */
export async function nightsOwed(db: Db, i: Pick<Install, 'id' | 'people' | 'installedAt'>, person: string, tonight: string, zone: string): Promise<string[]> {
  const from = clockIn(zone, new Date(i.people.find((x) => x.user === person)?.at ?? i.installedAt)).day;
  const days = Array.from({ length: NIGHTS_BACK }, (_, n) => dayBefore(tonight, NIGHTS_BACK - n)).filter((d) => d >= from);
  if (!days.length) return [];
  const fires = await db.query<{ night: string; held: string | null; refused: string | null; state: string | null }>(
    `select f.cause ->> 'night' as night, f.held, f.refused, c.state
       from job_fires f left join sprout_conversation_rows c on c.job_run = f.run
      where f.install_id = $1 and f.person = $2 and f.cause ->> 'night' = any($3::text[])`,
    [i.id, person, days],
  );
  const closed = new Set(
    fires
      .filter((f) => {
        const stand = f.held !== null ? 'held' : f.refused !== null ? 'refused' : runStand(f.state ?? 'sent');
        return !unrun(stand) && stand !== 'failed' && stand !== 'withdrawn';
      })
      .map((f) => f.night),
  );
  return days.filter((d) => !closed.has(d));
}
