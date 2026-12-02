-- Governance the hub keeps for any tree source (VAN-3091, VAN-3092): each
-- change to a topic hand-off, a scope's rules_from, or a scope's home is an
-- event with who made it and when. A batch is one act; undoing it is a new
-- batch that names the one it undoes. The fold of the events is the state.
create table governance_events (
  seq bigserial primary key,
  org_id text not null references orgs(id),
  batch text not null,
  at timestamptz not null default now(),
  by text not null,
  surface text not null,
  change jsonb not null,
  undoes text
);
create index governance_events_org on governance_events (org_id, seq);

-- The topics a tree held move in once, as the hub's first batch.
insert into governance_events (org_id, batch, by, surface, change)
select s.org_id, 'moved-in', 'the hub', 'api', jsonb_build_object('what', 'topic', 'scope', s.id, 'topic', t.key, 'grant', t.value)
  from scopes s, jsonb_each(s.topics) t
 order by s.org_id, s.id, t.key;
alter table scopes drop column topics;

-- catalog.topics retires: a tree read from the catalog takes its topics from the hub.
update orgs set settings = jsonb_set(settings, '{scopes,catalog}', (settings -> 'scopes' -> 'catalog') - 'topics')
 where settings -> 'scopes' -> 'catalog' ? 'topics';
