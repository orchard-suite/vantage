-- The standing conversation a person named on their own machine for a
-- program (ORC-1025): an order written in a browser for their machine
-- wakes it. One for each person and program; naming another replaces it.
create table standing_runs (
  org_id text not null references orgs(id),
  user_id text not null,
  scope_id text not null,
  run_id text not null,
  named_at timestamptz not null default now(),
  primary key (org_id, user_id, scope_id)
);
