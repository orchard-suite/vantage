-- The hub's day in SQL (VAN-3140): an item waits until the day it starts,
-- read in the estate's time zone. The hub sets the zone each time it
-- migrates (hub_day_zone); until then the day is UTC's.
create or replace function hub_today() returns text language sql stable as $$ select to_char(now() at time zone 'UTC', 'YYYY-MM-DD') $$;
