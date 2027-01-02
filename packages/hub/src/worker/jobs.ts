/**
 * The job table: enqueue, claim with FOR UPDATE SKIP LOCKED, finish or
 * retry with backoff. Every job keeps a readable log of its runs. The hub's
 * workers claim from it by lane (lanes.ts), and the shared connector pool
 * leases connector runs over the API and nothing else. A job that ends
 * leaves `jobs` for `job_history` in the statement that ends it, so the
 * table workers claim from holds only what waits and runs (VAN-4002).
 */
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';

export type JobKind = 'render' | 'gc' | 'purge' | 'ingest' | 'overlay' | 'redraw' | 'pictures' | 'release-redraw' | 'publication-run' | 'review' | 'drop-files' | 'revise' | 'generate' | 'connector-run' | 'exception-end' | 'due-notices' | 'proving-sweep' | 'insights' | 'broker' | 'catalog' | 'mirror-once' | 'mirror-fold' | 'index' | 'index-reconcile' | 'routines' | 'rules' | 'job-pass' | 'go-pass' | 'steering-lift' | 'job-stale' | 'job-plan' | 'plan-morning' | 'job-released' | 'job-intake' | 'job-showcase' | 'job-check' | 'job-send' | 'job-rules' | 'job-grant' | 'job-ends' | 'load-census' | 'bundle-notices' | 'space-lists' | 'rekey' | 'catalog-read' | 'catalog-net' | 'catalog-run' | 'catalog-runs' | 'ship-waits' | 'forecast' | 'kind-rework' | 'tool-switches' | 'agent-names' | 'secret-sweep' | 'step-look' | 'job-after' | 'job-templates' | 'gateway-read' | 'tool-moves' | 'run-notice' | 'file-sweep' | 'note-mail' | 'target-notice' | 'site-icons' | 'link-names' | 'reasons-again' | 'page-links' | 'own-words' | 'desk-quiet' | 'desk-monthly' | 'work-times' | 'follow-up' | 'held-mail';

/** The kind the shared connector pool runs, which holds the connectors' sign-in; no lane of the hub's takes it. */
export const POOL_KIND = 'connector-run';

/** Which kinds a claim takes: those it names, or with `except`, every kind but those. */
export interface Takes {
  readonly kinds: readonly string[];
  readonly except: boolean;
}

/** What the shared connector pool claims. */
export const POOL: Takes = { kinds: [POOL_KIND], except: false };
/** What a hub worker with no lanes claims: every kind but the pool's. */
export const EVERY_KIND: Takes = { kinds: [POOL_KIND], except: true };
export type JobState = 'queued' | 'running' | 'done' | 'failed';

export interface JobRow {
  readonly id: string;
  readonly org_id: string;
  readonly kind: JobKind;
  readonly payload: Record<string, unknown>;
  readonly state: JobState;
  readonly attempts: number;
  readonly max_attempts: number;
  readonly locked_by: string | null;
  readonly run_at: Date;
  readonly log: readonly JobLogLine[];
  readonly last_error: string | null;
  readonly dedupe_key: string | null;
  readonly created_at: Date;
}

export interface JobLogLine {
  readonly at: string;
  readonly level: 'info' | 'warn' | 'error';
  readonly message: string;
  readonly fields?: Record<string, unknown>;
}

export const JOBS_CHANNEL = 'vantage_jobs';

/**
 * Tells the workers a job is due. Every wake says the same, so a
 * transaction that queues many jobs sends one notice after it commits.
 */
export function wakeWorkers(db: Db): Promise<void> {
  return db.notify(JOBS_CHANNEL, 'due');
}

/** The columns a job has, live or finished. */
const COLUMNS = 'id, org_id, kind, payload, state, attempts, max_attempts, locked_by, locked_at, run_at, log, last_error, created_at, updated_at, dedupe_key';

/** Keeps the jobs a statement deleted (`gone`) as history, ended in `state`, with their log and error as given. */
function kept(gone: string, state: string, log = 'log', error = 'last_error'): string {
  return `insert into job_history (${COLUMNS}) select id, org_id, kind, payload, ${state}, attempts, max_attempts, null, locked_at, run_at, ${log}, ${error}, created_at, now(), dedupe_key from ${gone}`;
}

/**
 * Attempts per kind. A publication run records its own
 * failure as a run row and notifies, so it is not retried; the schedule
 * or a person queues the next one. A revision records its own failure on
 * its row and is not retried either: every attempt spends the
 * organization's tokens. A connector run records its own failure as a
 * failed run, and its schedule runs it again. Rendering, a pushed batch's
 * ingest, a release's redraws, and maintenance retry.
 */
export const DEFAULT_ATTEMPTS: Record<JobKind, number> = { render: 3, gc: 3, purge: 3, ingest: 3, overlay: 3, redraw: 2, pictures: 2, 'release-redraw': 3, 'publication-run': 1, review: 2, 'drop-files': 3, revise: 1, generate: 1, 'connector-run': 1, 'exception-end': 3, 'proving-sweep': 1, 'due-notices': 3, insights: 1, broker: 3, catalog: 3, 'mirror-once': 3, 'mirror-fold': 10, index: 3, 'index-reconcile': 2, routines: 3, rules: 3, 'job-pass': 3, 'go-pass': 3, 'steering-lift': 3, 'job-stale': 3, 'job-plan': 3, 'plan-morning': 3, 'job-released': 3, 'job-intake': 3, 'job-showcase': 3, 'job-check': 3, 'job-send': 3, 'job-rules': 3, 'job-grant': 3, 'job-ends': 3, 'load-census': 2, 'bundle-notices': 3, 'space-lists': 3, rekey: 3, 'catalog-read': 2, 'catalog-net': 1, 'catalog-run': 2, 'catalog-runs': 1, 'ship-waits': 1, forecast: 2, 'kind-rework': 3, 'tool-switches': 3, 'agent-names': 1, 'secret-sweep': 3, 'step-look': 1, 'job-after': 3, 'job-templates': 3, 'gateway-read': 1, 'tool-moves': 1, 'run-notice': 3, 'file-sweep': 5, 'note-mail': 5, 'target-notice': 3, 'site-icons': 3, 'link-names': 3, 'reasons-again': 2, 'page-links': 3, 'own-words': 3, 'desk-quiet': 3, 'desk-monthly': 3, 'work-times': 3, 'follow-up': 3, 'held-mail': 3 };

export interface NewJob {
  readonly orgId: string;
  readonly kind: JobKind;
  readonly payload: Record<string, unknown>;
  readonly runAt?: Date;
  readonly maxAttempts?: number;
  /**
   * A key unique across the table; a second enqueue with the same key is
   * dropped. The scheduler uses it so one minute enqueues one job however
   * many workers are watching the clock.
   */
  readonly scheduleKey?: string;
  /**
   * At most one queued job per key; a second enqueue while the first still
   * waits is dropped, and no two jobs with the key run at once. A
   * document's draws share `doc:<id>` (drawKey), so a burst of saves and
   * source runs draws it once, on one worker.
   */
  readonly dedupeKey?: string;
}

/** Queues a job, or brings the one that waits under its key forward when this one is due before it; the waiting one keeps its payload. */
export async function enqueueSooner(db: Db, job: NewJob & { readonly runAt: Date; readonly dedupeKey: string }): Promise<void> {
  await db.query(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key) values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (dedupe_key) where state = 'queued' do update set run_at = least(jobs.run_at, excluded.run_at), updated_at = now()`,
    [randomId(), job.orgId, job.kind, JSON.stringify(job.payload), job.runAt, job.maxAttempts ?? DEFAULT_ATTEMPTS[job.kind], job.dedupeKey],
  );
  if (+job.runAt <= Date.now()) await wakeWorkers(db);
}

/** The key every draw of one document shares. */
export function drawKey(documentId: string): string {
  return `doc:${documentId}`;
}

/** The draws of a document, first to last: a save's, a source refresh's, a new release's. */
export type DrawKind = 'render' | 'overlay' | 'redraw' | 'pictures';

/**
 * Queues a draw of a document's head. When one already waits, the two are
 * one draw of the kind that comes first (a save's runs its on-save
 * publications, and a release's yields to the rest), and nothing new is
 * queued. Returns the id of the job that will draw.
 */
export async function enqueueDraw(db: Db, job: { readonly orgId: string; readonly kind: DrawKind; readonly documentId: string; readonly payload?: Record<string, unknown> }): Promise<string> {
  const payload = { ...job.payload, documentId: job.documentId, head: true };
  const first = (kind: string): string => `case ${kind} when 'render' then 0 when 'overlay' then 1 else 2 end`;
  const rows = await db.query<{ id: string; inserted: boolean }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key) values ($1, $2, $3, $4, now(), $5, $6)
       on conflict (dedupe_key) where state = 'queued' do update set
         kind = case when ${first('excluded.kind')} < ${first('jobs.kind')} then excluded.kind else jobs.kind end,
         payload = case when ${first('excluded.kind')} < ${first('jobs.kind')} then excluded.payload else jobs.payload end,
         updated_at = now()
       returning id, (xmax = 0) as inserted`,
    [randomId(), job.orgId, job.kind, JSON.stringify(payload), DEFAULT_ATTEMPTS[job.kind], drawKey(job.documentId)],
  );
  const row = rows[0]!;
  if (row.inserted) await wakeWorkers(db);
  return row.id;
}

/** enqueueDraw for many documents in one statement: one draw of `kind` each, merged into a draw already queued as enqueueDraw merges it. */
export async function enqueueDraws(db: Db, job: { readonly orgId: string; readonly kind: DrawKind; readonly documentIds: readonly string[]; readonly payload?: Record<string, unknown> }): Promise<void> {
  const ids = [...new Set(job.documentIds)];
  if (!ids.length) return;
  const first = (kind: string): string => `case ${kind} when 'render' then 0 when 'overlay' then 1 else 2 end`;
  const rows = await db.query<{ inserted: boolean }>(
    `insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
       select d.id, $1, $2, $3::jsonb || jsonb_build_object('documentId', d.document_id, 'head', true), now(), $4, d.dedupe_key
         from unnest($5::text[], $6::text[], $7::text[]) as d(id, document_id, dedupe_key)
       on conflict (dedupe_key) where state = 'queued' do update set
         kind = case when ${first('excluded.kind')} < ${first('jobs.kind')} then excluded.kind else jobs.kind end,
         payload = case when ${first('excluded.kind')} < ${first('jobs.kind')} then excluded.payload else jobs.payload end,
         updated_at = now()
       returning (xmax = 0) as inserted`,
    [job.orgId, job.kind, JSON.stringify(job.payload ?? {}), DEFAULT_ATTEMPTS[job.kind], ids.map(() => randomId()), ids, ids.map(drawKey)],
  );
  if (rows.some((r) => r.inserted)) await wakeWorkers(db);
}

/** Enqueues the job and returns its id, or undefined when its schedule key was used or its dedupe key is already queued. */
export async function enqueue(db: Db, job: NewJob): Promise<string | undefined> {
  const id = randomId();
  const params = [id, job.orgId, job.kind, JSON.stringify(job.payload), job.runAt ?? new Date(), job.maxAttempts ?? DEFAULT_ATTEMPTS[job.kind], job.dedupeKey ?? null];
  const insert = 'insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)';
  const rows = job.scheduleKey
    ? await db.query<{ id: string }>(
        `with k as (insert into job_schedule_keys (key) values ($8) on conflict do nothing returning key)
         ${insert} select $1, $2, $3, $4::jsonb, $5::timestamptz, $6::int, $7 from k on conflict do nothing returning id`,
        [...params, job.scheduleKey],
      )
    : await db.query<{ id: string }>(`${insert} values ($1, $2, $3, $4, $5, $6, $7) on conflict do nothing returning id`, params);
  if (!rows.length) return undefined;
  await wakeWorkers(db);
  return id;
}

/** Moves to the history any job that ended in place in the live table, as a pod of an earlier release ends one; returns how many. */
export async function retireEnded(db: Db): Promise<number> {
  const rows = await db.query(`with gone as (delete from jobs where state in ('done', 'failed') returning *) ${kept('gone', 'state')} returning id`);
  return rows.length;
}

/** Renews the lease on jobs this worker is running. */
export async function renewLeases(db: Db, workerId: string, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db.query<{ id: string }>("update jobs set locked_at = now() where state = 'running' and locked_by = $1 and id = any($2::text[]) returning id", [workerId, ids]);
  return new Set(rows.map((r) => r.id));
}

/**
 * Takes back jobs whose lease lapsed: their worker died or hung. Each goes
 * back to the queue for another attempt, fails when it has none left, or
 * is done when a newer copy already waits under the same dedupe key.
 */
export async function reclaimExpired(db: Db, leaseSeconds: number): Promise<{ id: string; kind: string; state: JobState; locked_by: string | null }[]> {
  const lapsed = "'lease expired on worker ' || coalesce(locked_by, 'unknown')";
  return db.query(
    `with old as (
        select j.id, j.locked_by,
               case when exists (select 1 from jobs q where q.dedupe_key = j.dedupe_key and q.state = 'queued') then 'done' when j.attempts >= j.max_attempts then 'failed' else 'queued' end as next
          from jobs j where j.state = 'running' and j.locked_at < now() - ($1 || ' seconds')::interval for update skip locked),
      back as (
        update jobs j set state = 'queued', locked_by = null, run_at = now(), updated_at = now(), last_error = 'lease expired on worker ' || coalesce(old.locked_by, 'unknown')
          from old where j.id = old.id and old.next = 'queued' returning j.id, j.kind, old.locked_by),
      gone as (delete from jobs j using old where j.id = old.id and old.next <> 'queued' returning j.*, old.next),
      moved as (${kept('gone', 'next', 'log', lapsed)})
    select id, kind, 'queued' as state, locked_by from back
    union all select id, kind, next as state, locked_by from gone`,
    [String(leaseSeconds)],
  );
}

/** Puts this worker's running jobs back in the queue without spending an attempt; for a worker that stops before they finish. */
export async function releaseJobs(db: Db, workerId: string, ids: readonly string[]): Promise<number> {
  if (!ids.length) return 0;
  const rows = await db.query<{ id: string }>(
    `with old as (
        select j.id, exists (select 1 from jobs q where q.dedupe_key = j.dedupe_key and q.state = 'queued') as twin
          from jobs j where j.state = 'running' and j.locked_by = $1 and j.id = any($2::text[]) for update),
      back as (
        update jobs j set state = 'queued', locked_by = null, attempts = greatest(j.attempts - 1, 0), last_error = 'released by a stopping worker', updated_at = now()
          from old where j.id = old.id and not old.twin returning j.id),
      gone as (delete from jobs j using old where j.id = old.id and old.twin returning j.*),
      moved as (${kept('gone', "'done'", 'log', "'released by a stopping worker'")})
    select id from back union all select id from gone`,
    [workerId, ids],
  );
  if (rows.length) await wakeWorkers(db);
  return rows.length;
}

/** How long until this worker next has a job to claim with no notice, in milliseconds on the database's clock; each is missing when none waits. */
export interface Due {
  /** The first queued job it takes whose time comes and whose twin does not run. */
  readonly queuedIn?: number;
  /** The first running job whose lease lapses. */
  readonly lapsesIn?: number;
}

export async function nextDue(db: Db, takes: Takes, leaseSeconds: number): Promise<Due> {
  const row = (
    await db.query<{ queued: number | null; lapses: number | null }>(
      `select (extract(epoch from (select min(q.run_at) from jobs q where q.state = 'queued' and (q.kind = any($1::text[])) <> $2
                 and (q.dedupe_key is null or not exists (select 1 from jobs r where r.state = 'running' and r.dedupe_key = q.dedupe_key))) - now()) * 1000)::float8 as queued,
              (extract(epoch from (select min(locked_at) from jobs where state = 'running') + make_interval(secs => $3) - now()) * 1000)::float8 as lapses`,
      [takes.kinds, takes.except, leaseSeconds],
    )
  )[0];
  return { ...(row?.queued != null ? { queuedIn: row.queued } : {}), ...(row?.lapses != null ? { lapsesIn: row.lapses } : {}) };
}

/**
 * Claims the oldest runnable job of the kinds it takes for this worker, or
 * nothing: a save's draw first, since a person waits for it, then the
 * rest, and a new release's redraws last. A job whose dedupe key is
 * running waits for it.
 */
export async function claim(db: Db, workerId: string, takes: Takes = EVERY_KIND): Promise<JobRow | undefined> {
  const rows = await db.query<JobRow>(
    `update jobs set state = 'running', locked_by = $1, locked_at = now(), attempts = attempts + 1, updated_at = now()
      where id = (select q.id from jobs q where q.state = 'queued' and q.run_at <= now() and (q.kind = any($2::text[])) <> $3
                    and (q.dedupe_key is null or not exists (select 1 from jobs r where r.state = 'running' and r.dedupe_key = q.dedupe_key))
                    order by case q.kind when 'render' then 0 when 'redraw' then 2 when 'release-redraw' then 2 else 1 end, q.run_at, q.created_at limit 1 for update skip locked)
      returning *`,
    [workerId, takes.kinds, takes.except],
  );
  return rows[0];
}

/** Marks the job done, if this worker still holds it; false when its lease was taken back. */
export async function finish(db: Db, job: JobRow, lines: readonly JobLogLine[]): Promise<boolean> {
  // A twin queued while it ran waited for it, and no sleeping worker knows it can run now.
  const rows = await db.query<{ id: string; twin: boolean }>(
    `with gone as (delete from jobs where id = $1 and state = 'running' and locked_by = $3 returning *),
       moved as (${kept('gone', "'done'", 'log || $2::jsonb')} returning id)
     select id, exists (select 1 from jobs q where q.dedupe_key = $4 and q.state = 'queued') as twin from moved`,
    [job.id, JSON.stringify(lines), job.locked_by, job.dedupe_key],
  );
  if (rows[0]?.twin) await wakeWorkers(db);
  return rows.length > 0;
}

/** Fails the attempt; requeues with backoff until max_attempts, then marks failed. Returns 'running' when this worker no longer holds the job. */
export async function fail(db: Db, job: JobRow, error: string, lines: readonly JobLogLine[]): Promise<JobState> {
  // A newer copy queued while it ran takes its place, as a lapsed lease's does: it carries the retry, and this run ends failed.
  const twin = job.dedupe_key !== null && (await db.query("select 1 from jobs where dedupe_key = $1 and state = 'queued' limit 1", [job.dedupe_key])).length > 0;
  const exhausted = twin || job.attempts >= job.max_attempts;
  const state: JobState = exhausted ? 'failed' : 'queued';
  const delay = Math.min(300, 5 * 2 ** job.attempts);
  const rows = exhausted
    ? await db.query<{ id: string }>(
        `with gone as (delete from jobs where id = $1 and state = 'running' and locked_by = $4 returning *)
         ${kept('gone', "'failed'", 'log || $3::jsonb', '$2')} returning id`,
        [job.id, error, JSON.stringify(lines), job.locked_by],
      )
    : await db.query<{ id: string }>(
        `update jobs set state = 'queued', locked_by = null, last_error = $2, log = log || $3::jsonb, run_at = now() + ($4 || ' seconds')::interval, updated_at = now() where id = $1 and state = 'running' and locked_by = $5 returning id`,
        [job.id, error, JSON.stringify(lines), String(delay), job.locked_by],
      );
  if (rows.length && twin) await wakeWorkers(db);
  return rows.length ? state : 'running';
}

export async function jobById(db: Db, id: string): Promise<JobRow | undefined> {
  return (await db.query<JobRow>('select * from all_jobs where id = $1', [id]))[0];
}

export async function listJobs(db: Db, orgId: string, limit = 100): Promise<JobRow[]> {
  return db.query<JobRow>('select * from all_jobs where org_id = $1 order by created_at desc limit $2', [orgId, limit]);
}

/** Lines a job run collects for its history. */
export class JobLog {
  readonly lines: JobLogLine[] = [];
  add(level: JobLogLine['level'], message: string, fields?: Record<string, unknown>): void {
    this.lines.push({ at: new Date().toISOString(), level, message, ...(fields ? { fields } : {}) });
  }
}
