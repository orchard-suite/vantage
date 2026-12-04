-- Who files into a space's request kind (VAN-2027): a roster of its own,
-- apart from the grants that open a space, so a filer opens nothing else
-- there and the scope tree's sync never meets one. The organization's row
-- is the open door: every space that holds a request kind gets it now, so
-- nobody's door changes until its owner changes it.
create table filers (
  id text primary key,
  org_id text not null references orgs(id),
  workspace_id text not null references workspaces(id) on delete cascade,
  subject_kind text not null check (subject_kind in ('user', 'team', 'org')),
  subject_id text not null,
  created_at timestamptz not null default now(),
  unique (workspace_id, subject_kind, subject_id)
);
create index filers_subject on filers (subject_kind, subject_id);

alter table invites drop constraint invites_role_check;
alter table invites add constraint invites_role_check check (role in ('filer', 'viewer', 'author'));

insert into filers (id, org_id, workspace_id, subject_kind, subject_id)
select distinct on (k.workspace_id) md5(random()::text || clock_timestamp()::text || k.workspace_id), k.org_id, k.workspace_id, 'org', k.org_id
  from item_kinds k
 where coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'request'
on conflict (workspace_id, subject_kind, subject_id) do nothing;
