-- Folders nest (VAN-3110): a folder sits in another of its workspace, or
-- at the top. A name is unique among the folders beside it, whatever its
-- case. A top folder may hold a slug: the name a path reaches it by, which
-- is the slug of the document it once was, or the first folder of a page's
-- path in the journal contract.
alter table folders add column parent_id text references folders(id) on delete cascade;
alter table folders add column slug text;
alter table folders drop constraint folders_workspace_id_name_key;
create unique index folders_place on folders (workspace_id, coalesce(parent_id, ''), lower(name));
create unique index folders_slug on folders (workspace_id, slug) where slug is not null;
create index folders_parent on folders (parent_id) where parent_id is not null;
