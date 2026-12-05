-- The event log is read by item or by position (VAN-3122). A question across
-- items reads a table a worker keeps from the feed (VAN-3123), and the log
-- drops the indexes that searched it by content.

-- Where to find the events a question across items asks for: each event
-- under the keys it is found by (its hour, its run, its delegation, the run
-- a claim was for, the person a hold names, a time entry's person and day,
-- a move into done). A reader joins the log by position and time, which is
-- one month's piece.
create table event_keys (
  org_id text not null,
  key text not null,
  position bigint not null,
  at timestamptz not null,
  item_id text not null,
  primary key (org_id, key, position)
);
create index event_keys_at on event_keys (org_id, key, at);

-- What runs and claims did, one row for each `ran` and `claimed` event: who,
-- for which run, and what a run cost. Spend and claims are summed from here.
create table agent_acts (
  position bigint primary key,
  org_id text not null,
  at timestamptz not null,
  item_id text not null,
  kind_id text not null,
  type text not null,
  run text,
  agent_id text,
  actor_id text,
  -- The agent a claim was made for, and whether it took back work it lost.
  claim_agent text,
  back boolean not null default false,
  -- Whether a run said what it cost; a run with no cost counts as unpriced.
  priced boolean not null default false,
  amount numeric,
  currency text,
  tokens numeric
);
create index agent_acts_at on agent_acts (org_id, type, at);
create index agent_acts_agent on agent_acts (org_id, agent_id, type, at);
create index agent_acts_actor on agent_acts (org_id, actor_id, type, at);
create index agent_acts_run on agent_acts (org_id, run, position);

-- The log counted by the hour: how many events of each type each kind of
-- actor wrote to each kind of item, their data's size, and the earliest
-- time among them, so the start of an organization's log is read here.
create table event_tallies (
  org_id text not null,
  hour timestamptz not null,
  kind_id text not null,
  type text not null,
  actor_kind text not null,
  n bigint not null,
  bytes bigint not null,
  first_at timestamptz not null,
  primary key (org_id, hour, kind_id, type, actor_kind)
);
create index event_tallies_kind on event_tallies (kind_id);

drop index item_events_under, item_events_proposal, item_events_run, item_events_timed, item_events_at;

-- The three are filled here, with writes held off so the log stands still,
-- and their bookmarks set at its end at the shape the worker's models build
-- (models/event-keys.ts, agent-acts.ts, event-tallies.ts, each version 1).
-- A hub never waits on a worker to build them from the whole log.
lock table item_events in share mode;

insert into event_keys (org_id, key, position, at, item_id)
  select e.org_id, k, e.position, e.at, e.item_id from item_events e cross join unnest(array_remove(array[
    'run:' || e.run,
    'delegation:' || e.under_delegation,
    case when e.type = 'claimed' then 'claim-run:' || (e.data ->> 'run') end,
    case when e.type in ('held', 'claimed', 'released') then 'holder:' || (e.data ->> 'userId') end,
    case when e.type = 'timed' then 'timed:' || (e.data ->> 'userId') end,
    case when e.type = 'timed' then 'timed:' || (e.data ->> 'userId') || ':' || (e.data ->> 'day') end,
    case when e.type = 'timed' then 'timed-day:' || (e.data ->> 'day') end,
    case when e.type = 'moved' and e.data ->> 'class' = 'done' then 'done' end,
    'hour:' || to_char(e.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24')
  ], null)) k;

insert into agent_acts (position, org_id, at, item_id, kind_id, type, run, agent_id, actor_id, claim_agent, back, priced, amount, currency, tokens)
  select e.position, e.org_id, e.at, e.item_id, e.kind_id, e.type, e.run, e.agent_id, e.actor_id,
    case when e.type = 'claimed' then e.data ->> 'agentId' end,
    coalesce((e.data ->> 'back')::boolean, false),
    coalesce(e.type = 'ran' and e.data -> 'run' ? 'cost', false),
    (e.data -> 'run' -> 'cost' ->> 'amount')::numeric, e.data -> 'run' -> 'cost' ->> 'currency', (e.data -> 'run' -> 'cost' ->> 'tokens')::numeric
  from item_events e where e.type in ('ran', 'claimed');

insert into event_tallies (org_id, hour, kind_id, type, actor_kind, n, bytes, first_at)
  select org_id, date_trunc('hour', at, 'UTC'), kind_id, type, actor_kind, count(*), coalesce(sum(octet_length(data::text)), 0), min(at)
  from item_events group by org_id, 2, kind_id, type, actor_kind;

insert into feed_bookmarks (name, position, version)
  select m, coalesce((select max(position) from item_events), 0), 1 from unnest(array['event-keys', 'agent-acts', 'event-tallies']) m
  on conflict (name) do update set position = excluded.position, version = excluded.version;

analyze event_keys;
analyze agent_acts;
analyze event_tallies;
