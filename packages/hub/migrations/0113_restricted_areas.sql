-- A person's restricted area (VAN-2023): a hidden workspace an org admin
-- turns on for one person. It is a team-kind workspace at the restricted
-- level that the person owns, tied to their personal workspace. It takes
-- no grants, and nothing in it leaves the hub.
alter table workspaces add column area_of text references workspaces(id);
create unique index workspaces_one_area on workspaces (area_of) where area_of is not null and disabled_at is null;

-- An agent run that read an area (VAN-2023): what it learned there stays
-- there, so the run writes nowhere else until its person, in their own
-- session, clears the mark and says why.
create table run_marks (
  org_id text not null references orgs(id) on delete cascade,
  run text not null,
  area_id text not null references workspaces(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (org_id, run, area_id)
);
