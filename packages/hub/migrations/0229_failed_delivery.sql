-- Failed delivery is evidence (VAN-3064). A deployment or a check that
-- failed on a stage's evidence sends the item back, and item_rows keeps
-- the failure (the stage, what failed, its link, when) until newer
-- evidence for that stage succeeds, so a board marks it failed.
alter table item_rows add column failed jsonb;
drop view items;
create view items as select * from item_rows where discarded is null;
