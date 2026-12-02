/**
 * Keeps what a time system connector pushes (VAN-3097). A push names whole
 * periods: everything the source held for those days (hours, planned
 * hours) and for the months they cover (labor cost) is replaced by what
 * the push says, in one transaction. The people, charge lines, and working
 * calendars it names are kept as the newest push says. Rows are kept as
 * the time system gives them; people and programs are matched when read.
 */
import type { Time } from '@vantage/connectors';
import type { Db } from '../db/db.ts';

export interface Kept {
  readonly hours: number;
  readonly planned: number;
  readonly labor: number;
}

/** The months a period covers, as YYYY-MM. */
function monthsIn(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${from.slice(0, 7)}-01T00:00:00Z`); d.toISOString().slice(0, 10) < to; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) out.push(d.toISOString().slice(0, 7));
  return out;
}

/** Replaces the source's periods with what the push says. */
export async function keepTime(db: Db, source: { readonly id: string; readonly org_id: string }, t: Time): Promise<Kept> {
  const org = source.org_id;
  return db.transaction(async (tx) => {
    await tx.query(
      `insert into time_sources (source_id, org_id, system, hours_per_day, workdays, read_at) values ($1, $2, $3, $4, $5, now())
       on conflict (source_id) do update set system = excluded.system, hours_per_day = excluded.hours_per_day, workdays = excluded.workdays, read_at = now()`,
      [source.id, org, t.system, t.expected.hoursPerDay, t.expected.workdays],
    );
    for (const p of t.periods) {
      await tx.query('delete from time_hours where source_id = $1 and day >= $2::date and day < $3::date', [source.id, p.from, p.to]);
      await tx.query('delete from time_labor where source_id = $1 and month = any($2::text[])', [source.id, monthsIn(p.from, p.to)]);
    }
    for (const x of t.people) {
      await tx.query(
        `insert into time_people (source_id, org_id, id, name, email, calendar, active) values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (source_id, id) do update set name = excluded.name, email = excluded.email, calendar = excluded.calendar, active = excluded.active`,
        [source.id, org, x.id, x.name, x.email?.toLowerCase() ?? null, x.calendar ?? null, x.active],
      );
    }
    for (const l of t.lines) {
      await tx.query(
        `insert into time_lines (source_id, org_id, id, project, project_id, project_name, task, task_name, task_code, service_item) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         on conflict (source_id, id) do update set project = excluded.project, project_id = excluded.project_id, project_name = excluded.project_name, task = excluded.task, task_name = excluded.task_name, task_code = excluded.task_code, service_item = excluded.service_item`,
        [source.id, org, l.id, l.project, l.projectId, l.projectName ?? null, l.task ?? null, l.taskName ?? null, l.taskCode ?? null, l.serviceItem ?? null],
      );
    }
    for (const c of t.calendars) {
      await tx.query(
        `insert into time_calendars (source_id, org_id, id, name, hours_per_day, workdays, non_working) values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (source_id, id) do update set name = excluded.name, hours_per_day = excluded.hours_per_day, workdays = excluded.workdays, non_working = excluded.non_working`,
        [source.id, org, c.id, c.name ?? null, c.hoursPerDay, c.workdays, c.nonWorking],
      );
    }
    const rows = [...t.hours.map((h) => ['actual', h] as const), ...t.planned.map((h) => ['planned', h] as const)];
    for (let i = 0; i < rows.length; i += 1000) {
      const part = rows.slice(i, i + 1000);
      await tx.query(
        'insert into time_hours (source_id, org_id, kind, person, line, day, hours) select $1, $2, k, p, l, d::date, h from unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::double precision[]) as x(k, p, l, d, h)',
        [source.id, org, part.map(([k]) => k), part.map(([, h]) => h.person), part.map(([, h]) => h.line), part.map(([, h]) => h.day), part.map(([, h]) => h.hours)],
      );
    }
    for (const c of t.labor) {
      await tx.query('insert into time_labor (source_id, org_id, project, month, amount, currency) values ($1, $2, $3, $4, $5, $6) on conflict (source_id, project, month) do update set amount = excluded.amount, currency = excluded.currency', [source.id, org, c.project, c.month, c.amount, c.currency]);
    }
    return { hours: t.hours.length, planned: t.planned.length, labor: t.labor.length };
  });
}
