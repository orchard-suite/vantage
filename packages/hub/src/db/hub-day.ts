/**
 * The hub's day in SQL (VAN-3140). `hub_today()` answers today as
 * YYYY-MM-DD in the estate's time zone, so a wait on a date closes at the
 * start of the day where people work, and `hub_day_starts(day)` the
 * moment that day starts there, so a kept fact knows when its wait ends.
 * Each migrate writes the zone into both.
 */
import type { Db } from './db.ts';
import { zoneProblem } from '../day.ts';

/** Makes `hub_today()` and `hub_day_starts()` read the day in this zone. */
export async function setHubDay(db: Db, zone: string): Promise<void> {
  const problem = zoneProblem(zone);
  if (problem) throw new Error(problem);
  const z = zone.replace(/'/g, "''");
  await db.query(`create or replace function hub_today() returns text language sql stable as $$ select to_char(now() at time zone '${z}', 'YYYY-MM-DD') $$`);
  await db.query(`create or replace function hub_day_starts(day text) returns timestamptz language sql stable as $$ select (day::date)::timestamp at time zone '${z}' $$`);
}
