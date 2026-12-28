/**
 * What each job is to one reader: whether it works for them or for a
 * space (VAN-3082), whether it is on, and when it last ran. The Agents
 * page sorts Vantage's helpers by it, and says a helper whose job is on
 * nowhere looks unused.
 */
import type { Db } from '../db/db.ts';

export interface HelperJob {
  /** It runs for the reader as the person they are; otherwise it works for a space. */
  readonly personal: boolean;
  /** The reader has it on, or at least one space has. */
  readonly on: boolean;
  /** The reader turned it off themselves. */
  readonly turnedOff: boolean;
  /** How many spaces have it on, for a job that works for a space. */
  readonly spaces: number;
  /** When it last ran for the reader, or for a space. */
  readonly ran: string | null;
}

/** The jobs installed anywhere in the organization, by template. */
export async function helperJobs(db: Db, orgId: string, reader: string): Promise<ReadonlyMap<string, HelperJob>> {
  const rows = await db.query<{ template: string; personal: boolean; mine: boolean; off: boolean; spaces: number; ran: Date | null }>(
    `select i.template,
            bool_or(i.mode = 'personal' and i.removed_at is null) as personal,
            coalesce(bool_or(i.removed_at is null and i.mode = 'personal' and x.on), false) as mine,
            coalesce(bool_or(i.removed_at is null and i.mode = 'personal' and not x.on and x.by = $2), false) as off,
            count(distinct i.workspace_id) filter (where i.removed_at is null and i.mode <> 'personal' and i.on_by is not null)::int as spaces,
            max(f.at) as ran
       from job_installs i
       left join lateral (select (e ->> 'on')::boolean as on, e ->> 'by' as by from jsonb_array_elements(i.people) e where e ->> 'user' = $2 limit 1) x on true
       left join lateral (select max(j.at) as at from job_fires j where j.install_id = i.id and j.sent_at is not null and j.refused is null and j.person is not distinct from case when i.mode = 'personal' then $2 end) f on true
      where i.org_id = $1 group by i.template`,
    [orgId, reader],
  );
  return new Map(
    rows.map((r) => {
      // One template on both ways is the reader's own once they have it on.
      const personal = r.mine || (r.personal && r.spaces === 0);
      return [r.template, { personal, on: r.mine || r.spaces > 0, turnedOff: r.off, spaces: r.spaces, ran: r.ran ? new Date(r.ran).toISOString() : null }];
    }),
  );
}
