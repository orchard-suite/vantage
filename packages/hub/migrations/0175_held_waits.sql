-- A wait wakes only the run that held the item (ORC-1021): the fold keeps a
-- wait's run as the waiter only when that run held the item's claim. Waits a
-- run made while it only planned the item were folded before that rule, so
-- their rows still name a run that never held the item, and a wake would
-- hand that run the item and hold it from everyone else. This makes them
-- what the fold gives today: a waiter, or a wake's hold, whose run never
-- claimed the item is cleared.
update item_rows i set waiter = null
  where i.waiter is not null
    and not exists (select 1 from item_events e where e.item_id = i.id and e.type = 'claimed' and e.data ->> 'run' = i.waiter ->> 'run');
update item_rows i set resume_woke = false, resume_run = null, resume_agent = null, resume_until = null
  where i.resume_woke
    and not exists (select 1 from item_events e where e.item_id = i.id and e.type = 'claimed' and e.data ->> 'run' = i.resume_run);
