-- A record's page names the open work weighed against it (VAN-3151), so each
-- weighing that quotes a record is filed under that record with the other
-- keys the log is read by. One the worker has not folded yet keeps the row
-- it finds here.
insert into event_keys (org_id, key, position, at, item_id)
select e.org_id, 'against:' || (e.data -> 'line' ->> 'record'), e.position, e.at, e.item_id
  from item_events e
 where e.type = 'aligned' and e.data -> 'line' ->> 'record' is not null
on conflict do nothing;
analyze event_keys;
