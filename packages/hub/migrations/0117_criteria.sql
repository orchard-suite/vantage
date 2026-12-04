-- An item's criteria are the bullets under its Done when (VAN-0007). A
-- tick is an event that names a criterion's words and what met it;
-- item_rows keeps the fold of the ticks, as it keeps every other part of
-- an item's state, so a card counts them with no read of the history.
alter table item_rows add column ticks jsonb not null default '[]'::jsonb;
drop view items;
create view items as select * from item_rows where discarded is null;
