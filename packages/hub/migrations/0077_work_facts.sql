-- One set of counted facts (VAN-3081). Each row is one fact the item log
-- shows, on the day it happened in the estate's time zone, with the
-- workspace, scope, person, and agent it counts for: a run acting in a
-- workspace, an item a run worked, an item shipped with its time from claim
-- to shipped, a release that carried an item, an item that came back after
-- it shipped, an ask or an approval with how long it waited, and what a run
-- cost. The analytics view, the insight detectors, and the dataset tables
-- read these rows; none of them counts the log again. The hub recounts a
-- day when its events change, from the mark below, and the nightly net
-- recounts the last weeks.
create table work_facts (
  org_id text not null references orgs(id),
  day date not null,
  fact text not null check (fact in ('run', 'worked', 'shipped', 'release', 'came-back', 'ask', 'approval', 'spend')),
  workspace_id text not null,
  scope text,
  item_id text,
  user_id text,
  agent_id text,
  size text,
  ref text not null,
  value double precision,
  unit text
);
create index work_facts_day on work_facts (org_id, day, fact);

create table work_fact_marks (
  org_id text primary key references orgs(id),
  position bigint not null,
  counted_at timestamptz not null default now()
);
