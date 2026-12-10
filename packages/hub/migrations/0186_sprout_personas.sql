-- Sprout's personas (VAN-5046): named voices an organization's admins keep,
-- a layer between the estate's and a workspace's. A persona's text is a
-- layer in sprout_layers, kept under its name in the one history of
-- instruction text; whether it is on, and which teams it is open to, are
-- kept beside it and change no text.
alter table sprout_layers add column persona text;
alter table sprout_layers add constraint sprout_layers_one_owner check (workspace_id is null or persona is null);
drop index sprout_layers_version;
drop index sprout_layers_live;
create unique index sprout_layers_version on sprout_layers (org_id, coalesce(workspace_id, ''), coalesce(persona, ''), version);
-- One live version per layer.
create unique index sprout_layers_live on sprout_layers (org_id, coalesce(workspace_id, ''), coalesce(persona, '')) where state = 'live';

-- Each persona an admin named. The one named default needs no row: a hub
-- without one has it, on and open to everyone.
create table sprout_personas (
  org_id text not null references orgs(id),
  name text not null,
  active boolean not null default true,
  -- The team workspaces it is open to, by id; empty is everyone.
  teams text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (org_id, name)
);

-- The persona a conversation follows; none until its first turn names one.
-- A new column goes on the rows, and the view is made again with it.
alter table sprout_conversation_rows add column persona text;
create or replace view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;

-- The persona each turn followed, and its version then.
alter table sprout_turns add column persona text;
alter table sprout_turns add column persona_version integer;
