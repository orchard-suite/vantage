-- What a conversation on an item's step was opened for (VAN-5087): the
-- state the item stood in, kept as it is opened, so a step that moved on is
-- read from the item and never guessed from the times of the two. An older
-- one takes the state its item left first after it was opened, or stands in
-- now. `brought_back_at` is when its person took it off the settled shelf by
-- hand: it is theirs from then on, where a message only brings it back. The
-- view reads every column of the rows, so it is made again.
-- locks: sprout_conversation_rows, sprout_conversations
alter table sprout_conversation_rows add column step text, add column brought_back_at timestamptz;
create or replace view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;
update sprout_conversation_rows c
   set step = coalesce(
     (select e.data ->> 'from' from item_events e where e.item_id = c.item_id and e.type = 'moved' and e.at > c.created_at order by e.position limit 1),
     (select i.state from item_rows i where i.id = c.item_id))
 where c.works = 'step';
update sprout_conversation_rows set brought_back_at = unsettled_at where settled_at is null and unsettled_at > coalesce(sent_at, created_at);
analyze sprout_conversation_rows;
