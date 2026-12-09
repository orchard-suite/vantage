-- A showcase is no delivery (VAN-3143): a run that made only an item's
-- page tells nobody. This takes away the notices such runs left while
-- they still told: a finished run that made one file, which its own
-- verdict names as the page.
delete from notifications n using job_fires f
 where n.kind = 'job' and n.once_key = 'job:' || f.run
   and n.title like '% finished its run' and n.body like '% It made a file; %'
   and exists (select 1 from item_events e where e.run = f.run and e.type = 'showcased' and e.data ->> 'verdict' = 'made');
