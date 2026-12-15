-- A conversation's host (ORC-0077): where its agent runs. The hub keeps the
-- conversation's words, its person, and the line of messages that wait; a
-- host runs the agent and speaks the host contract.

-- The machine a conversation runs on, by the name its person gave it; none
-- runs in the hub. And its template: the agent it runs in, as its host names
-- it; none is Sprout's own. A new column goes on the rows, and the view is
-- made again with it.
alter table sprout_conversation_rows add column host text, add column template text;
create or replace view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;

-- The machines a person named as hosts of their own conversations.
create table sprout_hosts (
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  machine text not null,
  named_at timestamptz not null default now(),
  -- What its last hello said: the agent it runs, and the verbs it cannot do.
  agent text,
  cannot text[] not null default '{}',
  -- When its line to the hub last carried anything. A machine asleep goes quiet.
  seen_at timestamptz,
  primary key (org_id, user_id, machine)
);

-- Where a hosted conversation stands on its host.
create table sprout_hosted (
  conversation_id text primary key references sprout_conversation_rows(id) on delete cascade,
  -- closed, opening (a start or a resume is on its way), or open.
  state text not null default 'closed' check (state in ('closed', 'opening', 'open')),
  -- The host's session, which a resume names.
  session text,
  -- The place of the newest event the hub took since the conversation was
  -- opened; -1 takes the next whatever its place, after the host let some go.
  n integer not null default 0,
  -- The turn the host says is under way.
  turn text,
  -- A turn the hub took a message into whose send the host has yet to take.
  held text,
  -- The next message begins a session that knows nothing said before.
  fresh boolean not null default false,
  -- The conversation said it waits on its machine.
  away boolean not null default false
);

-- Commands on their way to a host, oldest first. One stays until the host
-- answers it, and is sent again when the line to the host drops first.
create table sprout_host_commands (
  id bigint generated always as identity primary key,
  org_id text not null,
  user_id text not null references users(id) on delete cascade,
  machine text not null,
  conversation_id text not null,
  command jsonb not null,
  created_at timestamptz not null default now()
);
create index sprout_host_commands_line on sprout_host_commands (user_id, machine, id);

analyze sprout_conversation_rows;
