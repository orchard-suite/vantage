-- The lines a run has read of one thing at one version, so reads in pages add up to a whole read (VAN-3066).
create table run_read_spans (
  org_id text not null references orgs(id) on delete cascade,
  run text not null,
  thing text not null,
  version text not null,
  spans jsonb not null,
  at timestamptz not null default now(),
  primary key (org_id, run, thing)
);
create index run_read_spans_at on run_read_spans (at);
