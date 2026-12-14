-- A space's leads (VAN-3179 point 2): the people its owner names to change
-- its kinds, its boards, and its rules. The owner is always one and is not
-- kept here; a person removed from the hub leaves every space's leads.
create table space_leads (
  org_id text not null references orgs(id),
  workspace_id text not null references workspaces(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  named_by text not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
