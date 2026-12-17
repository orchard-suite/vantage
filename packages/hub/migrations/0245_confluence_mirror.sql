-- A space may mirror a Confluence space as well as a Jira project (VAN-3202).
-- A Confluence mirror needs a type only when its mapping makes items, and it
-- keeps what it knows of the space it reads.
alter table workspace_mirrors drop constraint workspace_mirrors_tracker_check;
alter table workspace_mirrors add constraint workspace_mirrors_tracker_check check (tracker in ('jira', 'confluence'));
alter table workspace_mirrors alter column kind_id drop not null;
alter table workspace_mirrors add constraint workspace_mirrors_kind_check check (tracker <> 'jira' or kind_id is not null);

-- The place of a document or a folder among its siblings, as people (or the
-- wiki a mirror reads) order them (VAN-3046). Null sorts after, by name.
alter table documents add column place integer;
alter table folders add column place integer;

-- Each page and folder of a mirrored wiki, as the tree last said it: where it
-- sits, and the document, folder, or item the hub keeps it as.
create table workspace_mirror_pages (
  workspace_id text not null references workspaces(id) on delete cascade,
  page_id text not null,
  kind text not null check (kind in ('page', 'folder')),
  parent_id text,
  place integer,
  title text not null default '',
  url text not null default '',
  restricted boolean not null default false,
  -- The version whose text the hub last wrote; null until it has.
  version integer,
  document_id text references documents(id) on delete set null,
  folder_id text references folders(id) on delete set null,
  item_id text,
  -- How many values shaped like a secret the guard masked in its text.
  masked integer not null default 0,
  primary key (workspace_id, page_id)
);
