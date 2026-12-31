-- Everyone who asked for the same request after its first asker (VAN-3155
-- point 3), by id, in the order they came: worked out from its `joined`
-- events like every other column of its row. The view reads every column of
-- the rows, so it is made again. The index finds what a person asked for,
-- beside the one on the first asker.
-- locks: items, item_rows
alter table item_rows add column askers jsonb not null default '[]';
create or replace view items as select * from item_rows where discarded is null;
create index items_askers on item_rows using gin (askers) where discarded is null;
analyze item_rows;
