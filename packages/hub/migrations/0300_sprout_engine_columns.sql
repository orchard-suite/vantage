-- The engine's columns go, a release after the hub stopped using them
-- (VAN-5033 retired). A chat an older pod opened in the hub while the last
-- release rolled out moves to the sandbox first, as 0299 moved the rest.
-- locks: sprout_conversation_rows, sprout_conversations, sprout_queue, sprout_transcripts
update sprout_queue q set state = 'done' from sprout_conversation_rows c where q.conversation_id = c.id and c.host is null and q.state = 'taken';
update sprout_conversation_rows set state = 'done' where host is null and state in ('working', 'waiting');
update sprout_conversation_rows c set host = 'sandbox', template = coalesce(c.template, o.settings->'sprout'->'hosts'->>'template') from orgs o where c.host is null and o.id = c.org_id;
insert into sprout_hosted (conversation_id, recall) select id, true from sprout_conversation_rows c where not exists (select 1 from sprout_hosted h where h.conversation_id = c.id);

-- Its lease on a conversation, its turn clock, its session, and its quiet
-- mark. The view reads every column of the rows, so it is made again.
drop view sprout_conversations;
alter table sprout_conversation_rows
  drop column runner,
  drop column runner_until,
  drop column turn_at,
  drop column session_id,
  drop column quiet_at,
  alter column host set not null;
create view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;

-- A turn's moves between copies of the engine, and what it had spent when it
-- moved, go with the engine; so do the transcripts it kept for a takeover.
alter table sprout_queue drop column moves, drop column handed, drop column spent;
drop table sprout_transcripts;
