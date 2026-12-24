-- An item's tags (VAN-3219): plain words with no name and no value, from
-- the list its space keeps. They are worked out from the item's `tagged`
-- events, like every other column of its row, and a query's `tag:`
-- clause reads them through the index below. The view reads every column
-- of the rows, so it is made again.
-- locks: items, item_rows
alter table item_rows add column tags text[] not null default '{}';
drop view items;
create view items as select * from item_rows where discarded is null;
create index item_rows_tags on item_rows using gin (tags) where discarded is null;
analyze item_rows;
