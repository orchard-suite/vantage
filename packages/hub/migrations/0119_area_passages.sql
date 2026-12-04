-- Where a journal passage sat before it moved into its person's restricted
-- area (VAN-2025): the words just before it on the open day. Their
-- journal page sets the passage back in that place, marked, for them alone.
create table area_passages (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  area_id text not null references workspaces(id) on delete cascade,
  day text not null,
  text text not null,
  anchor text not null,
  created_at timestamptz not null default now()
);
create index area_passages_day on area_passages (area_id, day, created_at);
