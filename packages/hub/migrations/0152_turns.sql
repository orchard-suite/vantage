-- Every open item has a next turn (VAN-3129). item_rows keeps how many
-- lines of an item's Done when are open, and how many of those a commit or
-- a check meets rather than a person, worked out from its body and its
-- ticks on every write, so the queue and the orphan fact filter on them
-- with no read of the body. Null until the hub counts an item written
-- before; it counts those as it starts. held_back is the owner holding
-- started work back from their agents, folded from the delegated events;
-- no event has held one back yet.
alter table item_rows add column open_lines integer;
alter table item_rows add column open_work integer;
alter table item_rows add column held_back boolean not null default false;
drop view items;
create view items as select * from item_rows where discarded is null;
analyze item_rows;
