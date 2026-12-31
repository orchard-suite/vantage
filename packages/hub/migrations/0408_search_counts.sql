-- What people and agents search for, and what found nothing (VAN-3127):
-- one row for each day, place, door, and set of words. It holds no person,
-- no address, and no agent, so nobody can be read back from it. A row is
-- aimed at one space, one document, one registry, or, with none of the
-- three, the whole hub. Unmet counts the misses since the same words last
-- found something in the same place.
-- locks: orgs, workspaces, documents, decision_registries
create table search_counts (
  id bigint generated always as identity primary key,
  org_id text not null references orgs(id) on delete cascade,
  day date not null,
  workspace_id text references workspaces(id) on delete cascade,
  document_id text references documents(id) on delete cascade,
  registry_id text references decision_registries(id) on delete cascade,
  door text not null check (door in ('web', 'tools', 'cli', 'api', 'sprout')),
  who text not null check (who in ('person', 'agent')),
  words text not null,
  pattern boolean not null default false,
  said text not null,
  searches integer not null,
  misses integer not null,
  unmet integer not null,
  check (num_nonnulls(workspace_id, document_id, registry_id) <= 1),
  unique nulls not distinct (org_id, day, words, pattern, workspace_id, document_id, registry_id, door, who)
);
create index search_counts_unmet on search_counts (org_id, words) where unmet > 0;
create index search_counts_workspace on search_counts (workspace_id) where workspace_id is not null;
create index search_counts_document on search_counts (document_id) where document_id is not null;
create index search_counts_registry on search_counts (registry_id) where registry_id is not null;

-- Each row with the space it belongs to now: a document or a registry that
-- moved takes its words with it, so they open to who may open it there.
-- No space is the whole hub.
create view search_places as
  select s.*, coalesce(s.workspace_id, d.workspace_id, r.workspace_id) as place_id
    from search_counts s
    left join documents d on d.id = s.document_id
    left join decision_registries r on r.id = s.registry_id;
