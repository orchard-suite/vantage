-- How far an item's code has got, on a kind whose proof only shows beside
-- its items (VAN-3170): one fact, worked out from its `reached` events like
-- every other column of its row. The view reads every column of the rows,
-- so it is made again.
-- locks: items, item_rows
alter table item_rows add column reached jsonb;
drop view items;
create view items as select * from item_rows where discarded is null;
