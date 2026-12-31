-- An item a tracker brought was filed the day its ticket opened there, never
-- the day the hub copied it (VAN-3038). Its first event has always kept that
-- time; this step gives it to the items from before the fold read it. Only
-- rows a tracker brought are written, so no other write waits on it.
update item_rows i
   set created_at = (e.data -> 'imported' ->> 'opened')::timestamptz
  from item_events e
 where i.tracked_at is not null
   and e.item_id = i.id
   and e.type = 'created'
   and e.data -> 'imported' ->> 'opened' is not null
   and i.created_at is distinct from (e.data -> 'imported' ->> 'opened')::timestamptz;
