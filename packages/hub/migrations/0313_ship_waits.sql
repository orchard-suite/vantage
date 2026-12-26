-- Items that wait on a commit's release or its pipeline: how each wait
-- stands, as the git connector last read it, and whether it ended. The
-- link on the item says what is waited on; an item is blocked while a link
-- of this form has no row here with an end.
-- locks: item_rows
create table ship_waits (
  item_id text not null references item_rows (id) on delete cascade,
  target text not null,
  org_id text not null,
  repository text not null,
  sha text not null,
  state text,
  link text,
  asked_at timestamptz not null default now(),
  read_at timestamptz,
  ended_at timestamptz,
  primary key (item_id, target)
);
create index ship_waits_open on ship_waits (org_id, repository) where ended_at is null;
create trigger item_facts_ships after insert or delete or update of ended_at on ship_waits for each row execute function item_fact_mark('item', 'item_id');
