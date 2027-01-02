-- How long agents worked on each finished item (VAN-3124), worked out once it
-- is done from what its runs committed and finished, however it closed. The
-- events, the commits, and the meter say it all, so any row may be thrown
-- away: the work-times job works a missing one out again.
create table item_times (
  item_id text primary key references item_rows(id) on delete cascade,
  org_id text not null,
  -- The seconds of agent work, over every sitting; null when the meter does not know one of them, or no run worked it.
  seconds integer,
  -- How many runs worked it.
  runs integer not null,
  -- Each sitting: {run, at, seconds}, `at` when it ended; seconds null where the meter does not know.
  sittings jsonb not null default '[]',
  measured_at timestamptz not null
);
create index item_times_org on item_times (org_id);
