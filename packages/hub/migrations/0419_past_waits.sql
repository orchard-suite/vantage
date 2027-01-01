-- A start past what an item waits on keeps which waits it went past, so a
-- wait linked after the start holds the item again (VAN-3211). Each start
-- kept as a plain yes takes the waits the item had when it was given.
update item_rows i
   set go = jsonb_set(i.go, '{past}', coalesce((
         select jsonb_agg(l.target) from item_links l
          where l.item_id = i.id and l.rel = 'waits-on'
            and not exists (select 1 from item_events e
                             where e.item_id = i.id and e.type = 'linked' and e.data ->> 'rel' = 'waits-on' and e.data ->> 'target' = l.target
                               and e.position > (i.go ->> 'position')::bigint)), '[]'::jsonb))
 where i.go -> 'past' = 'true'::jsonb;
