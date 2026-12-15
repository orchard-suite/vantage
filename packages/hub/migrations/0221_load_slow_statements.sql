-- A slow call keeps its busiest statements, as the code sends them, so the
-- Load page says which statements made it slow (VAN-3107).
alter table load_slow add column statements jsonb not null default '[]'::jsonb;
