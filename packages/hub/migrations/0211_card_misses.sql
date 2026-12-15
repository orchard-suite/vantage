-- A miss is a card its reader could not act on as written (VAN-0014
-- point 9): an Explain press, a question back, or an ask the hub refused.
-- Each is kept against whoever wrote the card: an agent, a job, a person,
-- or a line of the hub's own. The hub's telemetry and its insight read
-- this table; nothing about an item's state does.
create table card_misses (
  id text primary key,
  org_id text not null references orgs(id),
  at timestamptz not null default now(),
  item_id text,
  card text,
  miss text not null check (miss in ('explain', 'question-back', 'refused-ask')),
  writer_kind text not null check (writer_kind in ('agent', 'job', 'person', 'hub')),
  writer_name text not null
);
create index card_misses_week on card_misses (org_id, at);

-- Each question asked, with what says who wrote it: the telemetry counts
-- a week's questions here beside its misses, so it never reads the event
-- log across items (VAN-3122).
create table card_asks (
  id text primary key,
  org_id text not null references orgs(id),
  at timestamptz not null default now(),
  item_id text not null,
  agent_id text,
  run text,
  person boolean not null,
  header text
);
create index card_asks_week on card_asks (org_id, at);
insert into card_asks (id, org_id, at, item_id, agent_id, run, person, header)
select e.id, e.org_id, e.at, e.item_id, e.agent_id, e.run, e.actor_id is not null, e.data ->> 'header'
  from item_events e
 where e.type = 'asked' and e.at > now() - interval '7 days';
