-- How each step ended, kept from the item feed (VAN-3123): one row for each
-- person a step asked, at the event that ended it. `how` is found (the hub
-- saw it done by its check), did (the person said so), cannot (the person
-- said why not), or withdrawn (the side that asked took it back). The
-- friction score reads these rows and never the log across items
-- (VAN-3122).
create table step_ends (
  position bigint not null,
  user_id text not null,
  org_id text not null,
  item_id text not null,
  at timestamptz not null,
  how text not null,
  primary key (position, user_id)
);
create index step_ends_person on step_ends (org_id, user_id, at);
