-- How far each job has read its workspace's feed (VAN-3115): one cursor per
-- install and person ('' for a workspace job), as the time in microseconds
-- and the thing of the last save it finished. No row is the beginning.
create table job_feed_cursors (
  org_id text not null references orgs(id),
  install_id text not null references job_installs(id) on delete cascade,
  person text not null,
  at_us bigint not null,
  ref text not null,
  updated_at timestamptz not null default now(),
  primary key (install_id, person)
);
