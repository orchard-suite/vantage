-- What a ticket's team does next, and by when: they write again, or they
-- wait for the one who asked. Worked out from its `next` events like every
-- other column of its row. The view reads every column of the rows, so it
-- is made again.
-- locks: items, item_rows
alter table item_rows add column next jsonb;
create or replace view items as select * from item_rows where discarded is null;
analyze item_rows;
