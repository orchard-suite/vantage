-- How a scope steers work across the programs under it (VAN-3086): caps,
-- floors, and target shares per program, how long a program may go
-- untouched, and the lineup, one order across kinds kept as item ids.
-- The text at `steering` is read and written from these rows.
create table steering (
  org_id text not null references orgs(id) on delete cascade,
  scope text not null,
  rules jsonb not null default '{}',
  lineup text[] not null default '{}',
  set_by text,
  set_at timestamptz not null default now(),
  primary key (org_id, scope)
);
