-- An answer goes back to whoever asked (VAN-3146). item_rows keeps an
-- answer no agent has read yet, folded from the answer and the question
-- it closed: the agent that asked and its person, or neither when the hub
-- asked. The next claim clears it. The queue offers the item to that agent.
alter table item_rows add column answer jsonb;
drop view items;
create view items as select * from item_rows where discarded is null;
create index item_rows_answer on item_rows (org_id) where answer is not null;
analyze item_rows;
