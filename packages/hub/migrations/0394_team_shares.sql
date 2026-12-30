-- The share of an item each team was given (VAN-3050): a percent by scope,
-- worked out from its `allocated` events like every other column of its
-- row. The view reads every column of the rows, so it is made again.
-- locks: items, item_rows
alter table item_rows add column shares jsonb not null default '{}';
drop view items;
create view items as select * from item_rows where discarded is null;
