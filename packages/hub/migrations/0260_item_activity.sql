-- An item's last activity, apart from when the hub last wrote it. For an
-- item a tracker brought, its activity is the tracker's own last change
-- (tracked_at), never the time its mirror or import wrote it, so a mirror
-- that reads every ticket again moves no item's activity. An item from
-- before keeps its last write as its activity until its mirror next reads
-- its ticket whole: every live Jira mirror owes that read once, and its
-- next run reads every ticket.
alter table item_rows add column tracked_at timestamptz;
alter table item_rows add column active_at timestamptz;
update item_rows set active_at = updated_at;
alter table item_rows alter column active_at set not null;
update workspace_mirrors set read_all = true where live and tracker = 'jira';
drop view items;
create view items as select * from item_rows where discarded is null;
create index item_rows_active on item_rows (org_id, active_at desc) where discarded is null;
analyze item_rows;
