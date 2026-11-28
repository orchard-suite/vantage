-- A standing delegation (VAN-2010): a scope's steward or a kind's owner
-- gives one agent a scope (and every scope under it) or a kind, with a
-- policy of the acts it may take alone, until an end date. Its events are
-- the truth, as an item's are (VAN-3006): the row is what they fold to,
-- written in the same transaction, and can be rebuilt from them.
create table standing_delegations (
  id text primary key,
  org_id text not null references orgs(id),
  number int not null check (number > 0),
  agent_id text not null,
  -- The person the agent acts for.
  agent_user text not null,
  granted_by text not null,
  scope text,
  kind_id text,
  policy jsonb not null,
  -- How long an item has had no change before the agent may close it.
  quiet_days int not null,
  -- The last day it is in force, in the estate's time zone.
  ends date not null,
  note text not null default '',
  granted_at timestamptz not null,
  revoked_at timestamptz,
  revoked_by text,
  position bigint not null,
  unique (org_id, number),
  check ((scope is null) <> (kind_id is null))
);
create index standing_delegations_agent on standing_delegations (agent_id) where revoked_at is null;

create table standing_delegation_events (
  position bigserial primary key,
  id text not null unique,
  org_id text not null references orgs(id),
  delegation_id text not null references standing_delegations(id) deferrable initially deferred,
  type text not null,
  actor_id text,
  agent_id text,
  data jsonb not null,
  at timestamptz not null default now()
);
create index standing_delegation_events_of on standing_delegation_events (delegation_id, position);

-- Every item event an agent makes under a delegation names it.
alter table item_events add column under_delegation text;
create index item_events_under on item_events (under_delegation, position desc) where under_delegation is not null;

-- The grantor hears when an agent's act under their delegation fails its policy.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused'
));
