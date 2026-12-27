-- Open work, kept (VAN-3123): what a person's List holds, counted, so the
-- Inbox reads a few rows and never every open item with its kind and its
-- space. open_leaves is one row for each open item of a work kind: where it
-- stands, under which parent, whether an open part of it stands in the
-- same place (then it is no leaf, and counts nowhere), and the other
-- places its open parts stand. open_counts adds them up by place and parts.
-- Scopes are the items' own; a page falls back to the space's as it reads.
create table open_leaves (
  item_id text primary key,
  org_id text not null,
  workspace_id text not null,
  scope text,
  parent_id text,
  home boolean not null,
  parts jsonb
);
create index open_leaves_space on open_leaves (workspace_id);
create index open_leaves_parent on open_leaves (parent_id) where parent_id is not null;

create table open_counts (
  workspace_id text not null,
  place text not null,
  org_id text not null,
  scope text,
  parts jsonb,
  n integer not null,
  primary key (workspace_id, place)
);
