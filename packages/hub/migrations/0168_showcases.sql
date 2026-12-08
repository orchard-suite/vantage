-- A finished item's showcase (VAN-3143). item_rows keeps the newest
-- verdict on whether the item has its page, folded from its showcased
-- events: the page a job or a person made, or that it gets none and why.
-- Null until a verdict is given; the hub works out which done items are
-- owed one. item_files keeps what a picture shows: its screen, whether it
-- is from before or after the change, and the data it was taken on.
alter table item_rows add column showcase jsonb;
alter table item_files add column shot jsonb;
drop view items;
create view items as select * from item_rows where discarded is null;
analyze item_rows;
