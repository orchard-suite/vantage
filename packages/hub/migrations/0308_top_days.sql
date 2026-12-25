-- Friction on a piece of work (VAN-3180): each day's snags on a top item
-- and every item under it, kept by the friction pass so Orchestrate's map
-- reads rows and never counts (VAN-3123). A new table; no live table is
-- locked.
create table top_days (
  org_id text not null references orgs (id),
  item_id text not null,
  day date not null,
  n integer not null,
  primary key (org_id, item_id, day)
);
create index top_days_day on top_days (org_id, day);
