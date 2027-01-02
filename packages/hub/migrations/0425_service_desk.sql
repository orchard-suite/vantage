-- Who works a service desk (VAN-5108): each space names the people and the
-- teams that work its requests, run the desk, or read its numbers. A
-- standing is no grant: it opens the desk and the space's requests, and
-- nothing else there.
-- locks: orgs, workspaces
create table desk_people (
  id text primary key,
  org_id text not null references orgs(id),
  workspace_id text not null references workspaces(id) on delete cascade,
  subject_kind text not null check (subject_kind in ('user', 'team')),
  subject_id text not null,
  standing text not null check (standing in ('agent', 'manager', 'reader')),
  created_at timestamptz not null default now(),
  unique (workspace_id, subject_kind, subject_id)
);
create index desk_people_subject on desk_people (subject_kind, subject_id);

create trigger shared_desk_people after insert or delete on desk_people for each row execute function shared_bump('reach');
create trigger shared_desk_people_changed after update on desk_people for each row when (old.* is distinct from new.*) execute function shared_bump('reach');
-- What a desk person writes on a request counts as its team's, so a change to who works the desk works its items' facts out again.
create trigger item_facts_desk_people after insert or update or delete on desk_people for each row execute function item_fact_mark('space', 'workspace_id');
