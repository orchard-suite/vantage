-- The forecast the hub gives each piece of work and each milestone as the
-- work on it begins, played again from the events (VAN-3055): the day its
-- 85 percent line falls on, and the same day for what it waited on. The
-- events say it all, so any row may be thrown away: the forecast job plays
-- a missing one again, and every one made another way than `how` says now.
create table forecast_replays (
  item_id text primary key references item_rows(id) on delete cascade,
  org_id text not null,
  -- When work on it began, which is when the forecast is made.
  made_at timestamptz not null,
  -- The day the forecast says it is done by, 85 times in 100; null when the past held too little to say.
  p85 text,
  -- Each open item it waited on, by id, with that item's own 85 percent day.
  waits jsonb not null default '{}',
  -- The way it was played; a change to how forecasts are made plays them all again.
  how integer not null
);
create index forecast_replays_due on forecast_replays (org_id, p85);
