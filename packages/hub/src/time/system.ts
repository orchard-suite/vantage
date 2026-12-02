/**
 * Keeps what a time system connector pushes (VAN-3097). A push names whole
 * periods: everything the source held for those days (hours) and for the
 * months they cover (labor cost) is replaced by what the push says, in one
 * transaction, and its planned time replaces the plan of those days
 * (`replacePlanned`, VAN-3095). The people, charge lines, and working
 * calendars it names are kept as the newest push says. Hours are kept as
 * the time system gives them, and matched to people and programs when
 * read; planned time is kept by person, so it is matched as it comes in.
 */
import type { Time } from '@vantage/connectors';
import type { Db } from '../db/db.ts';
import { replacePlanned, type Planned } from './planned.ts';

export interface Kept {
  readonly hours: number;
  readonly planned: number;
  /** Planned rows whose person no one in the hub is yet. */
  readonly unplaced: number;
  readonly labor: number;
}

/** The months a period covers, as YYYY-MM. */
function monthsIn(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${from.slice(0, 7)}-01T00:00:00Z`); d.toISOString().slice(0, 10) < to; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) out.push(d.toISOString().slice(0, 7));
  return out;
}

/**
 * The hub's person for each of a time system's people, by `source|id`: the
 * one the catalog gives that time system id (VAN-3097), else the one their
 * work email names.
 */
export async function timeUsers(db: Db, orgId: string): Promise<Map<string, string>> {
  const people = await db.query<{ source_id: string; id: string; email: string | null }>('select source_id, id, email from time_people where org_id = $1', [orgId]);
  const ids = new Map((await db.query<{ time_id: string; user_id: string }>('select time_id, user_id from person_time_ids where org_id = $1', [orgId])).map((r) => [r.time_id, r.user_id]));
  const emails = new Map(
    (await db.query<{ address: string; user_id: string }>('select a.address, a.user_id from person_addresses a join users u on u.id = a.user_id where a.org_id = $1 and u.disabled_at is null and a.address = any($2::text[])', [orgId, people.flatMap((x) => (x.email ? [x.email] : []))])).map((r) => [r.address, r.user_id]),
  );
  const out = new Map<string, string>();
  for (const x of people) {
    const user = ids.get(x.id) ?? (x.email ? emails.get(x.email) : undefined);
    if (user) out.set(`${x.source_id}|${x.id}`, user);
  }
  return out;
}

/** Replaces the source's periods with what the push says. */
export async function keepTime(db: Db, source: { readonly id: string; readonly org_id: string }, t: Time): Promise<Kept> {
  const org = source.org_id;
  await db.transaction(async (tx) => {
    await tx.query('insert into time_sources (source_id, org_id, system, read_at) values ($1, $2, $3, now()) on conflict (source_id) do update set system = excluded.system, read_at = now()', [source.id, org, t.system]);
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
    for (let i = 0; i < t.hours.length; i += 1000) {
      const part = t.hours.slice(i, i + 1000);
      await tx.query(
        'insert into time_hours (source_id, org_id, person, line, day, hours) select $1, $2, p, l, d::date, h from unnest($3::text[], $4::text[], $5::text[], $6::double precision[]) as x(p, l, d, h)',
        [source.id, org, part.map((h) => h.person), part.map((h) => h.line), part.map((h) => h.day), part.map((h) => h.hours)],
      );
    }
    for (const c of t.labor) {
      await tx.query('insert into time_labor (source_id, org_id, project, month, amount, currency) values ($1, $2, $3, $4, $5, $6) on conflict (source_id, project, month) do update set amount = excluded.amount, currency = excluded.currency', [source.id, org, c.project, c.month, c.amount, c.currency]);
    }
  });
  // Planned time is the plan the timesheet shows (VAN-3095): by person, day, and the line's project and task as the time system names them.
  const users = await timeUsers(db, org);
  const lines = new Map(t.lines.map((l) => [l.id, l]));
  const sums = new Map<string, Planned>();
  let unplaced = 0;
  for (const h of t.planned) {
    const userId = users.get(`${source.id}|${h.person}`);
    const l = lines.get(h.line);
    if (!userId || !l) {
      unplaced++;
      continue;
    }
    const row: Planned = { userId, day: h.day, project: l.projectName ?? l.projectId, ...(l.taskName ? { task: l.taskName } : {}), hours: h.hours };
    const key = `${row.userId}|${row.day}|${row.project}|${row.task ?? ''}`;
    sums.set(key, { ...row, hours: (sums.get(key)?.hours ?? 0) + h.hours });
  }
  let planned = 0;
  for (const p of t.periods) planned += await replacePlanned(db, org, p.from, p.to, [...sums.values()].filter((r) => r.day >= p.from && r.day < p.to));
  return { hours: t.hours.length, planned, unplaced, labor: t.labor.length };
}
