-- A run keeps when it last finished an item (VAN-3124): the meter times
-- the next run record it writes from there, so the hub never searches the
-- log across items for it.
alter table runs add column finished_at timestamptz;
update runs r set finished_at = f.at
  from (select org_id, run, max(at) as at from item_events where type = 'ran' and run is not null group by org_id, run) f
 where r.org_id = f.org_id and r.id = f.run;
