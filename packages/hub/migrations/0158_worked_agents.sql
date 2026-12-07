-- Who worked an item names each agent that claimed it too, as agent:<id>,
-- beside its person (VAN-3135), so a second agent's check is told apart
-- by identity. Each item folds its claims again: the agents, in the order
-- they first claimed it, and the state it stood in at each one's first.
with firsts as (
  select distinct on (e.item_id, e.data ->> 'agentId') e.item_id, 'agent:' || (e.data ->> 'agentId') as worker, e.position,
    coalesce(
      (select m.data ->> 'to' from item_events m where m.item_id = e.item_id and m.type = 'moved' and m.position < e.position order by m.position desc limit 1),
      (select c.data ->> 'state' from item_events c where c.item_id = e.item_id and c.type = 'created' limit 1)
    ) as state
  from item_events e
  where e.type = 'claimed' and coalesce(e.data ->> 'agentId', '') <> ''
  order by e.item_id, e.data ->> 'agentId', e.position
), agents as (
  select item_id, jsonb_agg(worker order by position) as workers, jsonb_object_agg(worker, state) filter (where state is not null) as states
  from firsts group by item_id
)
update item_rows i
   set worked_by = i.worked_by || (select coalesce(jsonb_agg(w), '[]'::jsonb) from jsonb_array_elements(a.workers) w where not i.worked_by @> jsonb_build_array(w)),
       worked_in = coalesce(a.states, '{}'::jsonb) || i.worked_in
  from agents a
 where a.item_id = i.id;
