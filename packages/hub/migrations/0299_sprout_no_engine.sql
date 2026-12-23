-- Vantage runs no chat of its own (VAN-5033 retired): every conversation runs
-- on a host, in a sandbox on the shared host or on a machine of its person's.
-- A conversation the hub's engine ran moves to the shared host, on the
-- estate's template for it where one is named, and its next message opens a
-- sandbox that is told what was said before. A message the engine had taken
-- is let go as done: its turn ended with the engine. The engine's columns
-- stay for the release before, whose pods serve until the rollout replaces
-- them; the next migration drops them.
-- locks: sprout_conversation_rows, sprout_queue
update sprout_queue q set state = 'done'
  from sprout_conversation_rows c
 where q.conversation_id = c.id and c.host is null and q.state = 'taken';
update sprout_conversation_rows set state = 'done' where host is null and state in ('working', 'waiting');
update sprout_conversation_rows c
   set host = 'sandbox',
       template = coalesce(c.template, o.settings->'sprout'->'hosts'->>'template')
  from orgs o
 where c.host is null and o.id = c.org_id;
insert into sprout_hosted (conversation_id, recall)
  select id, true from sprout_conversation_rows c
   where not exists (select 1 from sprout_hosted h where h.conversation_id = c.id);
