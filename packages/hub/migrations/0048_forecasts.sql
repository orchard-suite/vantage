-- The organization's forecast, computed from flow and the open plan
-- (VAN-3030). One row per organization, current while the feed's last
-- position and the day are the ones it was computed at. It never writes an
-- item's own dates.
create table forecasts (
  org_id text primary key references orgs(id),
  position bigint not null,
  day text not null,
  body jsonb not null,
  computed_at timestamptz not null default now()
);
