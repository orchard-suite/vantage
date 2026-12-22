-- A reviewer's grade of one sampled run of a job Vantage ships (VAN-3216):
-- each criterion of the job's rubric met or not, with why, and the score
-- the hub worked out from their weights. It keeps what the run was, so the
-- grades split by version, model, guidance, and space. A private run's
-- grade keeps no why.
create table job_grades (
  id text primary key,
  org_id text not null references orgs(id),
  run text not null unique,
  install_id text not null references job_installs(id) on delete cascade,
  workspace_id text not null references workspaces(id) on delete cascade,
  template text not null,
  version int,
  model text,
  guided boolean not null default false,
  rubric int not null,
  criteria jsonb not null,
  summary text,
  score numeric(5, 4) not null check (score >= 0 and score <= 1),
  review_run text not null,
  at timestamptz not null default now()
);
create index job_grades_of on job_grades (org_id, template, at desc);
create index job_grades_install on job_grades (install_id, at desc);

-- Whether the organization shares its jobs' scores with another hub
-- (ORC-0084): off until an admin turns it on, and then scores alone, read
-- with a token an admin made.
alter table job_settings add column share_scores boolean not null default false;
