/**
 * The light half of the intake net (VAN-3213): keeping a connector's read
 * of its intake, queuing the pass, and what one fire hands a run. Ingest
 * calls it and the fire reads it, so it imports only the job queue; the
 * pass itself lives in intake.ts.
 */
import type { Intake } from '@vantage/connectors';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { wakeWorkers } from '../worker/jobs.ts';
import type { SourceRow } from '../sources/repo.ts';

/** How long after a read the pass waits, so a read that lands in slices is one pass. */
export const INTAKE_QUIET_SECONDS = 30;
/** Where a run reads the requests it was handed, with their text. */
export const INTAKE_READ = '/api/v1/intake';

/** One request a fire hands a run: the connector that read it, and its key on the other hub. */
export interface Taken {
  readonly connector: string;
  readonly key: string;
}

/** Keeps a connector's read of its intake: exactly those requests, each with when it was first seen here. */
export async function keepIntake(db: Db, source: Pick<SourceRow, 'id' | 'org_id'>, read: readonly Intake[], at: Date): Promise<{ readonly kept: number; readonly left: number }> {
  const left = await db.query<{ key: string }>('delete from hub_intake where source_id = $1 and not (key = any($2::text[])) returning key', [source.id, read.map((r) => r.key)]);
  for (const r of read) {
    await db.query(
      `insert into hub_intake (source_id, org_id, key, title, url, state, asker, text, read_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (source_id, key) do update set title = excluded.title, url = excluded.url, state = excluded.state, asker = excluded.asker, text = excluded.text, read_at = excluded.read_at`,
      [source.id, source.org_id, r.key, r.title, r.url, r.state, r.asker ?? null, r.text, at],
    );
  }
  return { kept: read.length, left: left.length };
}

/** The key that keeps one intake pass over an organization queued at a time. */
export const intakePassKey = (orgId: string): string => `job-intake:${orgId}`;

/** Queues an intake pass once the caller's write commits, when an install starts on intake. */
export async function queueIntakePass(db: Db, orgId: string): Promise<void> {
  const rows = await db.query<{ id: string }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
     select $1, $2, 'job-intake', '{}'::jsonb, now() + make_interval(secs => $4), 3, $3 where exists (select 1 from job_installs where org_id = $2 and removed_at is null and trigger ->> 'on' = 'intake')
     on conflict do nothing returning id`,
    [randomId(), orgId, intakePassKey(orgId), INTAKE_QUIET_SECONDS],
  );
  if (rows.length) await wakeWorkers(db);
}
