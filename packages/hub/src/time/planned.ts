/**
 * Planned time, read from the organization's time system (VAN-3095,
 * VAN-3097): hours by person, day, and charge line, as the time system
 * names the line's project and task. A reader replaces whole periods, so a
 * plan taken out there is taken out here; nothing else writes it.
 */
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';

export interface Planned {
  readonly userId: string;
  readonly day: string;
  readonly project: string;
  readonly task?: string;
  readonly hours: number;
}

/** Replaces the plan of the days [from, to) with these rows, for everyone. */
export async function replacePlanned(db: Db, orgId: string, from: string, to: string, rows: readonly Planned[]): Promise<number> {
  for (const r of rows) if (r.day < from || r.day >= to) throw badRequest(`planned time on ${r.day} is outside the period ${from} to ${to}`);
  return db.transaction(async (tx) => {
    await tx.query('delete from time_planned where org_id = $1 and day >= $2::date and day < $3::date', [orgId, from, to]);
    for (const r of rows) {
      await tx.query('insert into time_planned (org_id, user_id, day, project, task, hours) values ($1, $2, $3, $4, $5, $6) on conflict (org_id, user_id, day, project, task) do update set hours = excluded.hours', [orgId, r.userId, r.day, r.project, r.task ?? '', r.hours]);
    }
    return rows.length;
  });
}

/** One person's plan in the days [from, to). */
export async function plannedOf(db: Db, orgId: string, userId: string, from: string, to: string): Promise<Planned[]> {
  const rows = await db.query<{ day: string; project: string; task: string; hours: number }>("select to_char(day, 'YYYY-MM-DD') as day, project, task, hours from time_planned where org_id = $1 and user_id = $2 and day >= $3::date and day < $4::date order by day, project, task", [orgId, userId, from, to]);
  return rows.map((r) => ({ userId, day: r.day, project: r.project, ...(r.task ? { task: r.task } : {}), hours: Number(r.hours) }));
}
