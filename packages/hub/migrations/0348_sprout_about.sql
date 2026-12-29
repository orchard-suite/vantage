-- The thing Ask Sprout opened a conversation on (VAN-5021 point 7), by its
-- lasting key: `item:<id>`, `record:<id>`, `doc:<id>`. A person has one such
-- conversation for each thing, so a second press finds the first one, and two
-- windows at once make one. The newest one already asked from an item is that
-- item's from now on; older ones stay as they are. The view reads every column
-- of the rows, so it is made again.
-- locks: sprout_conversation_rows, sprout_conversations
alter table sprout_conversation_rows add column about_key text;
create or replace view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;
update sprout_conversation_rows c set about_key = 'item:' || c.item_id
  from (select distinct on (org_id, user_id, item_id) id from sprout_conversation_rows
         where item_id is not null and works is null and hidden_at is null and job_run is null and forked_from is null
         order by org_id, user_id, item_id, updated_at desc) n
 where n.id = c.id;
create unique index sprout_conversation_rows_about on sprout_conversation_rows (org_id, user_id, about_key) where about_key is not null and hidden_at is null;
analyze sprout_conversation_rows;
