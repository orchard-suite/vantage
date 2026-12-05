-- The event log is split by the month of the event (VAN-3122). It is read
-- by item or by position, and a rule that must hold across the whole log
-- lives in its own small table: an event's id in item_event_ids, a write's
-- idempotency key in item_event_keys. A position is unique because one
-- sequence hands it out; the key of each piece is its position and time.

-- Makes the month pieces from the month of `since` to the month of `until`
-- that do not exist yet. A piece is made apart and then attached, with a
-- check that proves its range, so the log's writers and readers never wait
-- on it.
create function item_event_months(since timestamptz, until timestamptz) returns integer
language plpgsql as $$
declare
  m date := date_trunc('month', since at time zone 'UTC')::date;
  last date := date_trunc('month', until at time zone 'UTC')::date;
  piece text;
  made integer := 0;
begin
  while m <= last loop
    piece := 'item_events_' || to_char(m, 'YYYYMM');
    if to_regclass(piece) is null then
      execute format('create table %I (like item_events including defaults including constraints)', piece);
      execute format('alter table %I add constraint %I check (at >= %L::timestamptz and at < %L::timestamptz)', piece, piece || '_range', m::text || ' 00:00:00+00', (m + interval '1 month')::date::text || ' 00:00:00+00');
      execute format('alter table item_events attach partition %I for values from (%L) to (%L)', piece, m::text || ' 00:00:00+00', (m + interval '1 month')::date::text || ' 00:00:00+00');
      execute format('alter table %I drop constraint %I', piece, piece || '_range');
      made := made + 1;
    end if;
    m := (m + interval '1 month')::date;
  end loop;
  return made;
end $$;

alter table item_events rename to item_events_whole;
alter sequence item_events_position_seq owned by none;
-- Its indexes take names the split log takes; the copy reads it whole and needs none.
alter table item_events_whole drop constraint item_events_pkey, drop constraint item_events_id_key;
drop index item_events_key, item_events_item, item_events_feed, item_events_under, item_events_proposal, item_events_run, item_events_timed, item_events_at;

create table item_events (
  position bigint not null default nextval('item_events_position_seq'),
  id text not null,
  org_id text not null references orgs (id),
  item_id text not null references item_rows (id) deferrable initially deferred,
  kind_id text not null,
  type text not null,
  v integer not null default 1,
  actor_id text,
  actor_kind text not null check (actor_kind in ('person', 'agent', 'token', 'import', 'app', 'system')),
  surface text not null,
  at timestamptz not null default now(),
  data jsonb not null,
  idempotency_key text,
  answer text not null,
  agent_id text,
  under_delegation text,
  proposal text,
  run text,
  token_id text,
  primary key (position, at)
) partition by range (at);
alter sequence item_events_position_seq owned by item_events.position;

create index item_events_item on item_events (item_id, position desc);
create index item_events_feed on item_events (org_id, position);
create index item_events_under on item_events (under_delegation, position desc) where under_delegation is not null;
create index item_events_proposal on item_events (proposal) where proposal is not null;
create index item_events_run on item_events (org_id, run, position) where run is not null;
create index item_events_timed on item_events ((data ->> 'userId'), (data ->> 'day')) where type = 'timed';
create index item_events_at on item_events (org_id, at);

-- Every month the log holds, and the months ahead a worker keeps made.
select item_event_months(coalesce((select min(at) from item_events_whole), now()), now() + interval '2 months');

insert into item_events select position, id, org_id, item_id, kind_id, type, v, actor_id, actor_kind, surface, at, data, idempotency_key, answer, agent_id, under_delegation, proposal, run, token_id from item_events_whole;

create table item_event_ids (
  id text primary key,
  position bigint not null
);
insert into item_event_ids (id, position) select id, position from item_events_whole;

-- The answer a keyed write gave, so the same write sent again answers it.
create table item_event_keys (
  org_id text not null,
  key text not null,
  item_id text not null,
  actor_id text,
  answer text not null,
  position bigint not null,
  primary key (org_id, key)
);
insert into item_event_keys (org_id, key, item_id, actor_id, answer, position)
  select org_id, idempotency_key, item_id, actor_id, answer, position from item_events_whole where idempotency_key is not null;

drop table item_events_whole;

analyze item_events;
analyze item_event_ids;
analyze item_event_keys;
