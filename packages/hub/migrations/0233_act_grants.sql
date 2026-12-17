-- A person grants their agents a named act once: an act the hub refuses
-- to every agent call, such as applying a fold or publishing a status
-- edition. From then the hub lets the person's agents take it, and writes
-- down each time one does. Its events are the truth, as a delegation's
-- are (VAN-3006): the row is what they fold to, written in the same
-- transaction, and can be rebuilt from them.
create table act_grants (
  id text primary key,
  org_id text not null references orgs(id),
  number int not null check (number > 0),
  -- The person who granted it; it covers only agents acting for them.
  user_id text not null,
  act text not null,
  -- One named agent, or null for every agent acting for the person.
  agent_id text,
  note text not null default '',
  granted_at timestamptz not null,
  revoked_at timestamptz,
  uses int not null default 0,
  used_at timestamptz,
  position bigint not null,
  unique (org_id, number)
);
create index act_grants_in_force on act_grants (org_id, user_id, act) where revoked_at is null;

create table act_grant_events (
  position bigserial primary key,
  id text not null unique,
  org_id text not null references orgs(id),
  grant_id text not null references act_grants(id) deferrable initially deferred,
  type text not null,
  actor_id text,
  agent_id text,
  data jsonb not null,
  at timestamptz not null default now()
);
create index act_grant_events_of on act_grant_events (grant_id, position);
