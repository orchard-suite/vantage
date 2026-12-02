-- Numbers about a person open by an analytics grant (VAN-3094). A grant
-- sits beside viewer and author: on a workspace, its owner gives it; on a
-- scope, its steward gives it, and it covers every workspace that scope
-- owns. A grant names a person or a team.
create table analytics_grants (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  workspace_id text references workspaces(id) on delete cascade,
  scope text,
  subject_kind text not null check (subject_kind in ('user', 'team')),
  subject_id text not null,
  granted_by text,
  granted_at timestamptz not null default now(),
  check ((workspace_id is null) <> (scope is null))
);
create unique index analytics_grants_one on analytics_grants (org_id, coalesce(workspace_id, ''), coalesce(scope, ''), subject_kind, subject_id);
create index analytics_grants_subject on analytics_grants (org_id, subject_kind, subject_id);

-- Whether a scope's numbers by person go into the dataset tables. The
-- nearest scope above that says decides; unset all the way up, they do not.
create table scope_sharing (
  org_id text not null references orgs(id) on delete cascade,
  scope text not null,
  people boolean not null,
  set_by text,
  set_at timestamptz not null default now(),
  primary key (org_id, scope)
);

-- Each person's manager, as the catalog relates them (VAN-3088), read on
-- each catalog fill. The catalog is the only writer.
create table person_managers (
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  manager_id text not null references users(id) on delete cascade,
  primary key (org_id, user_id)
);
create index person_managers_manager on person_managers (org_id, manager_id);
