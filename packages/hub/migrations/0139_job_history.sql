-- Finished jobs leave the table workers claim from (VAN-4002): a job that
-- ends moves to job_history in the statement that ends it, so `jobs` holds
-- only what waits and what runs, at any size.

create table job_history (
  id text primary key,
  org_id text not null references orgs(id),
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  state text not null check (state in ('done', 'failed')),
  attempts int not null default 0,
  max_attempts int not null default 3,
  locked_by text,
  locked_at timestamptz,
  run_at timestamptz not null default now(),
  log jsonb not null default '[]'::jsonb,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  dedupe_key text
);
create index job_history_org on job_history (org_id, created_at desc);
create index job_history_kind on job_history (org_id, kind, created_at desc);
create index job_history_finished on job_history (updated_at);

-- A schedule key is unique across every job, live or finished, while its
-- history is kept: one minute or one day enqueues one job however many
-- workers watch the clock. It lives in its own small table, since a
-- finished job leaves the live one.
create table job_schedule_keys (
  key text primary key,
  at timestamptz not null default now()
);
create index job_schedule_keys_at on job_schedule_keys (at);

insert into job_schedule_keys (key, at) select schedule_key, created_at from jobs where schedule_key is not null;

insert into job_history (id, org_id, kind, payload, state, attempts, max_attempts, locked_by, locked_at, run_at, log, last_error, created_at, updated_at, dedupe_key)
  select id, org_id, kind, payload, state, attempts, max_attempts, locked_by, locked_at, run_at, log, last_error, created_at, updated_at, dedupe_key
  from jobs where state in ('done', 'failed');
delete from jobs where state in ('done', 'failed');

-- The previous release's pods serve until the rollout replaces them, so
-- `jobs` keeps its schedule_key column and its rule of a done state: they
-- may still end a job in place, and the daily gc moves any such job to
-- the history.

-- Every job, live or finished, for the reads that ask after one by id or
-- list what an organization ran.
create view all_jobs as
  select id, org_id, kind, payload, state, attempts, max_attempts, locked_by, locked_at, run_at, log, last_error, created_at, updated_at, dedupe_key from jobs
  union all
  select id, org_id, kind, payload, state, attempts, max_attempts, locked_by, locked_at, run_at, log, last_error, created_at, updated_at, dedupe_key from job_history;

analyze jobs;
analyze job_history;
analyze job_schedule_keys;
