-- A turn keeps what it read and named once. Pods that migrated
-- at the same moment each kept the things of the same old turns, so a turn
-- could hold them twice. The first kept stays, and the index holds every
-- writer to one from here on.
delete from sprout_events e
 using sprout_events k
 where e.body->>'kind' = 'turn.things'
   and k.body->>'kind' = 'turn.things'
   and k.conversation_id = e.conversation_id
   and k.body->>'turn' = e.body->>'turn'
   and k.seq < e.seq;
create unique index sprout_events_turn_things_once on sprout_events (conversation_id, (body->>'turn')) where body->>'kind' = 'turn.things';
