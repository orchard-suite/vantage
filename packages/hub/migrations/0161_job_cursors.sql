-- An organization with an install that reads the item events and no
-- bookmark yet starts its pass from the last event before its first such
-- install, so what happened after the install still fires it.
insert into job_cursors (org_id, position)
select f.org_id, coalesce((select max(e.position) from item_events e where e.org_id = f.org_id and e.at < f.first), 0)
from (
  select org_id, min(installed_at) as first
  from job_installs
  where removed_at is null and trigger ->> 'on' in ('item', 'triage')
  group by org_id
) f
on conflict (org_id) do nothing;
