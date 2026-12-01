-- A workspace's journal (VAN-3083): one page a day, each day with its own
-- versions. A version's text is a blob in the page store, by its hash; the
-- day row holds the head and its revision, so a write that names a moved
-- revision changes nothing.
create table journal_versions (
  id text primary key,
  org_id text not null references orgs(id),
  workspace_id text not null references workspaces(id) on delete cascade,
  day text not null,
  hash text not null,
  size integer not null,
  revision text not null,
  author_user_id text references users(id) on delete set null,
  agent text,
  surface text not null,
  message text not null default '',
  rollback_of text,
  parent_id text,
  created_at timestamptz not null default now()
);
create index journal_versions_day on journal_versions (workspace_id, day, created_at desc);

create table journal_days (
  workspace_id text not null references workspaces(id) on delete cascade,
  day text not null,
  org_id text not null references orgs(id),
  head_version_id text not null references journal_versions(id) on delete cascade,
  revision text not null,
  size integer not null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, day)
);
