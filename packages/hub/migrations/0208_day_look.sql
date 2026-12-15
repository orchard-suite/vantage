-- When a person's Today page last told the hub it was open, and when they
-- were last away from it (a gap of half an hour or more), so Your day can
-- say what came since they looked. Each is an instant, never what they saw.
alter table users add column day_looked timestamptz;
alter table users add column day_since timestamptz;

-- The items touched since a moment, which Your day reads by item to find
-- the asks a person settled and the showcases made for them (VAN-3122).
create index item_rows_touched on item_rows (org_id, updated_at) where discarded is null;
