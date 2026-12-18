-- An item's last activity, apart from when the hub last wrote it. For an
-- item a tracker brought, its activity is the tracker's own last change
-- (tracked_at), never the time its mirror or import wrote it, so a mirror
-- that reads every ticket again moves no item's activity.
--
-- This step changes the shape alone. An item from before has no activity
-- yet: `backfillActivity` gives each its last write in small batches once
-- the migrations are in, marks every live Jira mirror to read its tickets
-- whole once, and only then holds the column to not null.
--
-- A read through the view locks the view and then item_rows, so this step
-- takes them in that order, before anything else.
lock table items in access exclusive mode;
alter table item_rows add column tracked_at timestamptz;
alter table item_rows add column active_at timestamptz;
alter table item_rows alter column active_at set default now();
drop view items;
create view items as select * from item_rows where discarded is null;
create index item_rows_active on item_rows (org_id, active_at desc) where discarded is null;
