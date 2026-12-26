-- The Control room counts each day's acts from the hourly tallies
-- (VAN-3123). This index holds what that count reads, by the hour, so it
-- never visits the table. Only event_tallies is locked, while the index
-- builds.
create index event_tallies_day on event_tallies (org_id, hour) include (actor_kind, n);
