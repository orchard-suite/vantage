-- What each person and their agents did, by position, for the Desk's timeline (VAN-3135). A
-- worker keeps it from the item feed (VAN-3123), so the timeline never reads the log across items.
create table actor_events (
  position bigint primary key,
  org_id text not null,
  actor_id text not null,
  at timestamptz not null,
  type text not null
);
create index actor_events_actor on actor_events (org_id, actor_id, at desc);
