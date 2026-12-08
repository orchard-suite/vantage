-- A question is a fact on an item, never a state (VAN-3137). item_rows
-- keeps the questions asked on an item that nobody has answered yet,
-- folded from its asked and answered events, so the Desk, the queue, and
-- the waiting fact read them with no read of the log. Items asked before
-- this keep their question in a move into a waiting state; the hub carries
-- it over as an asked event when it restates them out of that state.
alter table item_rows add column questions jsonb not null default '[]'::jsonb;
drop view items;
create view items as select * from item_rows where discarded is null;
analyze item_rows;
