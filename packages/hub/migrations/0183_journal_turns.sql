-- A person's finished turns, waiting for their journal job (JNL-5002): the
-- prompt they wrote and the agent's own messages, never tool output. The job
-- marks each written or passed; its words are cleared after a short hold, and
-- the row stays for the counts.
create table journal_turns (
  id text primary key,
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  workspace_id text not null references workspaces(id) on delete cascade,
  source text not null,
  conversation text not null,
  machine text,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  received_at timestamptz not null default now(),
  words text,
  chars integer not null,
  state text not null default 'waiting',
  reason text,
  run text,
  settled_at timestamptz,
  unique (org_id, user_id, source, conversation, started_at)
);
create index journal_turns_waiting on journal_turns (org_id, user_id, ended_at) where state = 'waiting';
create index journal_turns_settled on journal_turns (settled_at) where words is not null and state <> 'waiting';
