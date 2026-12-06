-- Sprout's outside tools (ORC-0063, ORC-0067). A live template names tools
-- the runtime's gate calls as the person. A workspace template is installed
-- into one workspace, as a job is; a personal template is switched on once
-- for the whole organization.
alter table job_installs drop constraint job_installs_mode_check;
alter table job_installs add constraint job_installs_mode_check check (mode in ('workspace', 'personal', 'live'));

-- The organization's switch for a personal template: on or off, for one
-- version. It is every person's consent, so the row keeps who set it.
create table tool_switches (
  org_id text not null references orgs(id),
  -- The template, by its name in the catalog's agent_template.
  template text not null,
  -- The version the admin switched on; a newer one serves nobody until it is switched on.
  version integer not null,
  is_on boolean not null,
  set_by text not null references users(id),
  set_at timestamptz not null default now(),
  primary key (org_id, template)
);

-- Every time a switch was set, by whom, to what.
create table tool_switch_events (
  position bigserial primary key,
  org_id text not null references orgs(id),
  template text not null,
  version integer not null,
  is_on boolean not null,
  actor_id text not null references users(id),
  at timestamptz not null default now()
);
create index tool_switch_events_of on tool_switch_events (org_id, template, position);

-- A live session: one person's set of tools at the gate, fixed when it
-- opens. The runtime reads it back before it answers a secret, so the row
-- is what the hub stands behind. It holds no secret.
create table live_sessions (
  id text primary key,
  org_id text not null references orgs(id),
  user_id text not null references users(id),
  -- The conversation it serves; the session outlives a deleted conversation only as history.
  conversation_id text references sprout_conversations(id) on delete set null,
  -- One turn a person scheduled, with nobody there to click.
  scheduled boolean not null default false,
  -- The templates the hub gives the person: [{template, version, install, workspace}].
  grants jsonb not null,
  -- What the hub declares of its own tools: {risks, tools: [{id, sends_out}]}.
  hub jsonb not null,
  opened_at timestamptz not null default now(),
  ended_at timestamptz
);
create index live_sessions_open on live_sessions (org_id, user_id) where ended_at is null;
create index live_sessions_age on live_sessions (opened_at);
