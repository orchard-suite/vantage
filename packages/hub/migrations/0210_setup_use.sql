-- What a space's setup was last used for (VAN-3179 point 8), so a space
-- sees the pieces nobody uses.
--
-- The day a saved query was last run, kept once a day. A query saved
-- before the hub kept it starts from the day it was last changed: a query
-- someone changed was in use then.
alter table saved_queries add column opened_at timestamptz;
update saved_queries set opened_at = updated_at;
analyze saved_queries;

-- When an item last entered each stage of each kind, kept by a worker from
-- the item feed (VAN-3123), so the question never searches the log
-- (VAN-3122). The worker fills it from the whole log on its first pass.
create table stage_entries (
  kind_id text not null,
  state text not null,
  last_at timestamptz not null,
  primary key (kind_id, state)
);
