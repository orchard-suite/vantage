-- An approved item pins what it rests on (VAN-3111). The pin is data on
-- the approval's event; item_rows keeps the fold of it, as it keeps every
-- other part of an item's state, so the stale fact reads it with a join.
-- Each thing a pin names keeps a version that moves only when what it
-- says moves: an item its body, a record its substance, a box its hash,
-- a standard its edition, and a seam the records the spine cites on it.
alter table item_rows add column footing jsonb;
create index item_rows_footing on item_rows using gin (footing jsonb_path_ops) where footing is not null;
drop view items;
create view items as select * from item_rows where discarded is null;

-- What a record decides, as one value: a write marked minor leaves it.
-- Its arguments: title, status, decision, consequences, position, and the record that superseded it.
create function decision_substance(text, text, text, text, jsonb, text) returns text language sql immutable as $$
  select md5(concat_ws(chr(31), $1, $2, $3, $4, coalesce($5::text, ''), coalesce($6, '')))
$$;
alter table decisions add column substance text;
update decisions set substance = decision_substance(title, status, decision, consequences, position, superseded_by_id);

-- A box's hash: what it says, without the boxes inside it or the records
-- it cites. The parts index reads every document again to fill it.
alter table things add column hash text;
update documents set parts_version_id = null;

-- The seams of each registry's spine (VAN-3072), as the spine's head
-- cites them: one row for each record on each seam.
create table spine_seams (
  org_id text not null references orgs(id) on delete cascade,
  workspace_id text not null references workspaces(id) on delete cascade,
  n int not null,
  name text not null,
  decision_id text not null references decisions(id) on delete cascade,
  primary key (workspace_id, n, decision_id)
);
create index spine_seams_decision on spine_seams (decision_id);
