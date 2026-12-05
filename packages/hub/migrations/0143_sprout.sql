-- Sprout's conversations (VAN-5027): each person's own, as many as they
-- start, each on its own Claude Code session. Nobody else reads one, admins
-- included; the owner deletes one or all, and the organization's retention
-- deletes what is older.
create table sprout_conversations (
  id text primary key,
  org_id text not null references orgs(id),
  user_id text not null references users(id),
  title text not null default '',
  state text not null default 'done' check (state in ('working', 'waiting', 'done', 'failed')),
  model text not null default '',
  mode text not null default 'default' check (mode in ('default', 'plan')),
  -- Claude Code's session, named by its first turn.
  session_id text,
  -- The last event's place in the conversation.
  seq bigint not null default 0,
  -- The copy of the hub running it now, and until when that holds unless renewed.
  runner text,
  runner_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sprout_conversations_owner on sprout_conversations (user_id, updated_at desc);
create index sprout_conversations_age on sprout_conversations (org_id, updated_at);

-- Every fact of a conversation in order: the stream a late reader reads first.
create table sprout_events (
  conversation_id text not null references sprout_conversations(id) on delete cascade,
  seq bigint not null,
  at timestamptz not null default now(),
  body jsonb not null,
  primary key (conversation_id, seq)
);

-- Messages a person wrote while Sprout worked, each until a turn takes it.
create table sprout_queue (
  id text primary key,
  conversation_id text not null references sprout_conversations(id) on delete cascade,
  text text not null,
  page jsonb,
  state text not null default 'queued' check (state in ('queued', 'taken', 'dropped')),
  created_at timestamptz not null default now()
);
create index sprout_queue_waiting on sprout_queue (conversation_id, created_at) where state = 'queued';

-- Claude Code's own transcript of each session, so every copy of the hub resumes it.
create table sprout_transcripts (
  session_id text not null,
  subpath text not null default '',
  n bigserial,
  project_key text not null,
  uuid text,
  entry jsonb not null,
  primary key (session_id, subpath, n)
);
create unique index sprout_transcripts_once on sprout_transcripts (session_id, subpath, uuid) where uuid is not null;

-- What each turn spent. It outlives its conversation, so a month's use stays counted (VAN-2011).
create table sprout_turns (
  id text primary key,
  org_id text not null references orgs(id),
  user_id text not null references users(id),
  conversation_id text references sprout_conversations(id) on delete set null,
  model text not null,
  outcome text not null check (outcome in ('done', 'stopped', 'failed')),
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  created_at timestamptz not null default now()
);
create index sprout_turns_usage on sprout_turns (org_id, user_id, created_at);

-- A version a Sprout change saved names its conversation, for the person who asked.
alter table versions add column conversation_id text references sprout_conversations(id) on delete set null;

-- Every use of the organization's model, one row a request: revisions and
-- drawings from words, and Sprout's turns. The limits and the spend page read it.
create view ai_use as
  select org_id, requested_by as user_id, model, kind, state = 'accepted' as accepted,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at
    from revisions
  union all
  select org_id, user_id, model, 'sprout', false,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at
    from sprout_turns;
