-- Old work gets real dates (VAN-3038). An item keeps when work on it
-- began, and the day a person attested it was done; an imported ticket
-- keeps the tracker's own dates. Every value here is what the fold
-- answers for the events already in the log, so a rebuild agrees.
alter table items add column began timestamptz;
alter table items add column attested date;

-- An imported item that has not moved since reached its state when the
-- tracker closed the ticket, or else when it was opened.
update items i
   set state_since = coalesce((e.data -> 'imported' ->> 'closed')::timestamptz, (e.data -> 'imported' ->> 'opened')::timestamptz)
  from item_events e
 where e.item_id = i.id and e.type = 'created' and e.data ? 'imported'
   and not exists (select 1 from item_events m where m.item_id = i.id and m.type = 'moved');

-- Work began when the ticket was opened, for one imported under way or
-- done; otherwise at the first move into an in-progress state.
update items i
   set began = coalesce(
     (select (e.data -> 'imported' ->> 'opened')::timestamptz from item_events e
       where e.item_id = i.id and e.type = 'created' and e.data ? 'imported' and e.data ->> 'class' in ('in-progress', 'done')),
     (select min(m.at) from item_events m where m.item_id = i.id and m.type = 'moved' and m.data ->> 'class' = 'in-progress'));
