-- Mirror workspaces (VAN-3076). A workspace may be read-only by its
-- owner's choice, may name the native workspace it sits under (its
-- sister), and may mirror one tracker project through a connector of its
-- own. A mirror is live until its owner cuts it over; after that the row
-- stays as the workspace's provenance.
alter table workspaces add column read_only boolean not null default false;
alter table workspaces add column sister_id text references workspaces(id) on delete set null;
create index workspaces_sister on workspaces (sister_id) where sister_id is not null;

create table workspace_mirrors (
  workspace_id text primary key references workspaces(id) on delete cascade,
  org_id text not null references orgs(id),
  -- The connector that writes it; null once that connector is deleted after cutover.
  source_id text references sources(id) on delete set null,
  tracker text not null check (tracker in ('jira')),
  site text not null,
  project text not null,
  -- The kind its items are, and the import's mapping file that places each ticket.
  kind_id text not null references item_kinds(id),
  mapping text not null,
  live boolean not null default true,
  started_by text references users(id),
  started_at timestamptz not null default now(),
  cut_by text references users(id),
  cut_at timestamptz,
  -- What the last batch could not place, by what and its value.
  unmapped jsonb not null default '{}'::jsonb
);
create unique index workspace_mirrors_source on workspace_mirrors (source_id) where source_id is not null;

-- An item file that came from a tracker keeps the attachment's id there, so a re-read never sends it twice.
alter table item_files add column ref text;
create unique index item_files_ref on item_files (item_id, ref) where ref is not null;

-- Each mirrored ticket's links as the tracker last said them, so a link to
-- a ticket that arrives in a later batch is made when it does.
create table workspace_mirror_links (
  workspace_id text not null references workspaces(id) on delete cascade,
  from_ref text not null,
  type text not null,
  to_ref text not null,
  primary key (workspace_id, from_ref, type, to_ref)
);
create index workspace_mirror_links_to on workspace_mirror_links (workspace_id, to_ref);
