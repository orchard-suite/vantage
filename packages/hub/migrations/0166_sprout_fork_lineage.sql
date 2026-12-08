-- Forks made before sprout_conversations kept forked_from get it from their
-- own fork event. A fork of a fork holds its source's fork event too, among
-- the events it copied, so the newest one is its own. A source that is gone
-- leaves the fork with none.
with own as (
  select distinct on (conversation_id) conversation_id, body->>'from' as source
  from sprout_events
  where body->>'kind' = 'forked'
  order by conversation_id, seq desc
)
update sprout_conversations c
set forked_from = own.source
from own
where c.id = own.conversation_id
  and c.forked_from is null
  and exists (select 1 from sprout_conversations s where s.id = own.source);
