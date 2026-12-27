-- A go (VAN-3211 point 12): a person's start, as one fact on the item. It
-- is worked out from the item's `go`, `go-off`, and `go-kept` events, like
-- every other column of its row, and the check reads the open items that
-- have one through the index below. The view reads every column of the
-- rows, so it is made again.
--
-- The check's bookmark keeps its place under its new name, and its queued
-- passes go: the next item write queues a fresh one. A wake that carries
-- news keeps the words its session hears, since no item holds them.
-- locks: items, item_rows, order_cursors, wake_outcomes
alter table item_rows add column go jsonb;
drop view items;
create view items as select * from item_rows where discarded is null;
create index item_rows_go on item_rows (org_id) where go is not null and discarded is null and class in ('not-started', 'in-progress');
alter table order_cursors rename to go_cursors;
delete from jobs where kind = 'order-pass';
alter table wake_outcomes add column message text;
analyze item_rows;
