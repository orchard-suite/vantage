-- A session's news, kept (VANW-6389, VAN-3123): one row for each thing a
-- run should hear, written when it happens. A read model folds the feed
-- into it (a person's note on an item the run claims, a step a person
-- closed that such an item waits on, a person stopping the run), and a
-- resume writes its own row. A run's beat hands its rows back and deletes
-- them in the one statement that marks the run alive, so a row here is
-- news not yet told.
create table run_news (
  id bigint generated always as identity primary key,
  org_id text not null,
  run text not null,
  -- The feed position it came from; none for a resume, which the feed never carries.
  position bigint,
  at timestamptz not null,
  kind text not null check (kind in ('heard', 'done', 'stopped', 'resumed')),
  item_id text,
  -- The step a person closed, for `done`.
  step_id text,
  actor_id text,
  text text,
  -- The items a resume lets the run take back, by key.
  items text[]
);
create index run_news_run on run_news (org_id, run);
create index run_news_at on run_news (at);
