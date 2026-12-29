-- The model a conversation's last turn ran on, by its exact id, so a list
-- names its version (VAN-5087): what its person picked is a family's name,
-- or nothing. Filled once from the turns each conversation in a person's
-- list already holds. The view reads every column of the rows, so it is
-- made again.
-- locks: sprout_conversation_rows, sprout_conversations
alter table sprout_conversation_rows add column ran text;
create or replace view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;
update sprout_conversation_rows c set ran = t.model
  from (select distinct on (e.conversation_id) e.conversation_id, e.body->>'model' as model
          from sprout_events e join sprout_conversation_rows r on r.id = e.conversation_id and r.job_run is null
         where e.body->>'kind' in ('turn.started', 'turn.ended') and e.body->>'model' <> ''
         order by e.conversation_id, e.seq desc) t
 where t.conversation_id = c.id;
