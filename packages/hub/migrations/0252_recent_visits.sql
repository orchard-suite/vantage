-- What each person opened last (VAN-5075 point 4): one row per thing, moved
-- to the top when it is opened again, never a second row. The rail's Recent
-- reads the newest; a write trims the list to its cap.
create table recent_visits (
  user_id text not null references users(id) on delete cascade,
  org_id text not null references orgs(id),
  thing text not null check (thing in ('item', 'record', 'doc')),
  thing_id text not null,
  opened_at timestamptz not null default now(),
  primary key (user_id, thing, thing_id)
);
create index recent_visits_newest on recent_visits (user_id, opened_at desc);
