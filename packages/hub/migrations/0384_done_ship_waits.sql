-- A wait on a release or a pipeline is now followed after its item is
-- reported done. One left open by an item that ended before this rule was
-- never read again, and what it waited for is long over: it ends where it
-- was asked, so nothing reads it and no session is woken for it now.
update ship_waits s set state = 'gone', ended_at = s.asked_at - interval '1 second'
  from item_rows i
  where i.id = s.item_id and s.ended_at is null and i.class in ('done', 'parked') and s.asked_at < now() - interval '1 hour';
