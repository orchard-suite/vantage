-- A person's snoozes (VAN-3141): one row per person and item, read with
-- the Desk and never folded into an item. `until` ends it; a row marked
-- `awake` is a person's unsnooze of an item that snoozed itself, which
-- keeps it on their Desk until that day.
create table item_snoozes (
  user_id text not null references users(id) on delete cascade,
  item_id text not null references item_rows(id) on delete cascade,
  org_id text not null,
  until timestamptz not null,
  awake boolean not null default false,
  at timestamptz not null default now(),
  primary key (user_id, item_id)
);
create index item_snoozes_item on item_snoozes (item_id);
