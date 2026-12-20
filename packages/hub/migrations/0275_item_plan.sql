-- The plan an item is in and its place there (VAN-3211). A plan is a set
-- of work a person filled by hand, in the order they gave; an item is in
-- one plan at a time, and none is the backlog. Both are worked out from
-- the item's `planned` events, like every other column of its row.
--
-- A read through the view locks the view and then item_rows, so this step
-- takes them in that order, before anything else.
lock table items in access exclusive mode;
alter table item_rows add column plan_id text;
alter table item_rows add column plan_rank text collate "C";
drop view items;
create view items as select * from item_rows where discarded is null;
create index item_rows_plan on item_rows (plan_id, plan_rank) where plan_id is not null and discarded is null;
analyze item_rows;
