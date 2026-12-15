-- Dashboards (VAN-5058, VAN-5059 points 5 and 11): a person's own boards
-- in their personal workspace, and a space's boards, which every member
-- sees after their own. Each is a list of widgets in order, each with its
-- size and what it points at. Only the workspace's owner changes one; a
-- member hides it or copies it.
create table dashboards (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  workspace_id text not null references workspaces(id) on delete cascade,
  slug text not null,
  name text not null,
  widgets jsonb not null default '[]',
  created_by text references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, slug)
);
