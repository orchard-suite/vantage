-- What each place holds, kept (VAN-3123): when its open work last changed,
-- how much of it each kind has, and what it finished by the hour, so
-- Orchestrate reads a few rows a place and never every item. place_items is
-- one row for each item counted, which says where it is counted now;
-- place_open and place_shipped add them up. A place here is a space and the
-- item's own scope, '' for none; a page falls back to the space's as it reads.
create table place_items (
  item_id text primary key,
  workspace_id text not null,
  place text not null,
  kind_id text not null,
  changed timestamptz,
  shipped timestamptz,
  top boolean not null,
  leaf boolean not null
);
create index place_items_changed on place_items (workspace_id, place, kind_id, changed) where changed is not null;
create index place_items_kind on place_items (kind_id);

create table place_open (
  workspace_id text not null,
  place text not null,
  kind_id text not null,
  n integer not null,
  changed timestamptz,
  primary key (workspace_id, place, kind_id)
);

create table place_shipped (
  workspace_id text not null,
  place text not null,
  kind_id text not null,
  hour timestamptz not null,
  top boolean not null,
  leaf boolean not null,
  n integer not null,
  primary key (workspace_id, hour, place, kind_id, top, leaf)
);
