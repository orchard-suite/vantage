/**
 * The hub's day in SQL (VAN-3140). `hub_today()` answers today as
 * YYYY-MM-DD in the estate's time zone, so a wait on a date closes at the
 * start of the day where people work. Each migrate writes the zone into it.
 */
import type { Db } from './db.ts';
import { zoneProblem } from '../day.ts';

/** Makes `hub_today()` read the day in this zone. */
export async function setHubDay(db: Db, zone: string): Promise<void> {
  const problem = zoneProblem(zone);
  if (problem) throw new Error(problem);
  await db.query(`create or replace function hub_today() returns text language sql stable as $$ select to_char(now() at time zone '${zone.replace(/'/g, "''")}', 'YYYY-MM-DD') $$`);
}
