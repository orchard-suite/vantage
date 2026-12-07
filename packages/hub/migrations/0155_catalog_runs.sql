-- Runs in the catalog that items wait on (ORC-1019), as last read: whether
-- each ended, how, and who decides it while it waits. The catalog stays the
-- source: a row can be thrown away and read again. An item is blocked while
-- a run it waits on has no row here with an end.
create table catalog_runs (
  org_id text not null,
  run_id text not null,
  state text,
  title text,
  link text,
  decider text,
  reason text,
  ended_at timestamptz,
  heard_at timestamptz,
  error text,
  read_at timestamptz not null default now(),
  primary key (org_id, run_id)
);
