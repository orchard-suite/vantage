-- What the Sprout section of Admin counts (VAN-5021 point 19): what each
-- answer took, which acts it called and which failed, and how long each
-- part of its start took. Names, kinds, and counts only: never a word of
-- what a person asked or Sprout said. A turn on a person's own machine is
-- kept here too, at no cost to the hub, so everyone who uses Sprout counts;
-- ai_use stays what the hub pays for.
-- locks: orgs, users, teams, sprout_conversation_rows, sprout_turn_rows, sprout_turns, ai_use, sprout_layers
alter table sprout_turn_rows
  add column turn text,
  -- 'own' is a turn on the person's own machine.
  add column place text not null default 'shared' check (place in ('shared', 'own')),
  -- Why an answer died, as a kind.
  add column why text,
  -- From the ask to the first word, and the parts of it: {"place","machine","setup","think"} in ms.
  add column first_ms integer,
  add column parts jsonb not null default '{}',
  -- Where it was asked: page, full, card, or comment.
  add column asked_from text,
  -- {"<app>/<act>": {"calls": n, "errors": n}}: what it called outside its own machine.
  add column acts jsonb not null default '{}',
  -- What it ran on: {"agent": "<name>@<version>", "rules": n}.
  add column ran_on jsonb not null default '{}',
  -- It asked again what the message before it asked.
  add column again boolean not null default false,
  -- It is in the day's counts.
  add column counted boolean not null default false;
create or replace view sprout_turns as select * from sprout_turn_rows where run is null;
create or replace view ai_use as
  select org_id, requested_by as user_id, model, kind, state = 'accepted' as accepted,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at, cost_usd
    from revisions
  union all
  select org_id, user_id, model, 'sprout', false,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at, cost_usd
    from sprout_turns where place = 'shared'
  union all
  select org_id, user_id, model, 'ask', false,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at, cost_usd
    from ai_asks;
create unique index sprout_turn_rows_turn on sprout_turn_rows (conversation_id, turn) where turn is not null;
create index sprout_turn_rows_uncounted on sprout_turn_rows (org_id, created_at) where not counted;
create index sprout_turn_rows_time on sprout_turn_rows (org_id, created_at);

-- One failed call: what was called, the kind of failure, and the app's own
-- code for it. `fields` holds the names of what was sent and the kind of
-- each value, never a value; a marked one is the one the app named.
create table sprout_tool_fails (
  id bigserial primary key,
  org_id text not null references orgs(id),
  user_id text not null references users(id),
  at timestamptz not null,
  app text not null,
  act text not null,
  kind text not null,
  code text,
  fields jsonb not null default '[]',
  version integer,
  -- A later call of the same app worked in the same answer.
  past boolean not null default false,
  -- It was a job's call, not a chat's.
  job boolean not null default false
);
create index sprout_tool_fails_act on sprout_tool_fails (org_id, app, act, at);
create index sprout_tool_fails_time on sprout_tool_fails (org_id, at);

-- Each day's counts in the hub's zone: `what` is counted, by `key`. n is how
-- many, and total the money, milliseconds, or failures among them.
create table sprout_day_counts (
  org_id text not null references orgs(id),
  day date not null,
  what text not null,
  key text not null,
  n integer not null default 0,
  total double precision not null default 0,
  primary key (org_id, day, what, key)
);

-- Each person's day, for the counts by wave and team. No page names one.
create table sprout_person_days (
  org_id text not null references orgs(id),
  user_id text not null references users(id),
  day date not null,
  turns integer not null default 0,
  usd double precision not null default 0,
  primary key (org_id, day, user_id)
);
create index sprout_person_days_person on sprout_person_days (user_id, day);

-- A tool act that fails for more than one person or more than once in a
-- while: open until it works again or an admin says it is fixed.
create table sprout_problems (
  id text primary key,
  org_id text not null references orgs(id),
  app text not null,
  act text not null,
  kind text not null,
  state text not null default 'open' check (state in ('open', 'fixing', 'closed')),
  -- The app's version when it began, and the one before that it worked with.
  version integer,
  before integer,
  began_at timestamptz not null,
  last_at timestamptz not null,
  closed_at timestamptz,
  note text
);
create unique index sprout_problems_open on sprout_problems (org_id, app, act) where state <> 'closed';
create index sprout_problems_org on sprout_problems (org_id, began_at);

-- A new version tried on the first wave before everyone has it: a model, the
-- organization's rules, or an agent. While one is on, the people of the
-- first wave get what is new and everyone else what was there before.
create table sprout_trials (
  id text primary key,
  org_id text not null references orgs(id),
  kind text not null check (kind in ('model', 'rules', 'agent')),
  -- What it is a new version of: the model or agent by name, or empty for the rules.
  name text not null default '',
  -- What is tried, and what was there before.
  new jsonb not null,
  was jsonb not null,
  state text not null default 'on' check (state in ('on', 'given', 'back')),
  started_by text references users(id),
  started_at timestamptz not null default now(),
  ended_by text references users(id),
  ended_at timestamptz,
  -- It ended by the rollout's own rule: 'good' or 'bad'.
  by_rule text
);
create unique index sprout_trials_on on sprout_trials (org_id, kind, name) where state = 'on';
create index sprout_trials_org on sprout_trials (org_id, started_at desc);

-- What the organization answered on its Sprout cards (cards/org.ts), kept
-- with its instructions: one version holds both.
alter table sprout_layers add column cards jsonb not null default '{}';

-- Conversations whose turns were never described in their rows, or have
-- none: the worker reads each one's events once and takes its line away.
create table sprout_undescribed (conversation_id text primary key references sprout_conversation_rows(id) on delete cascade);
insert into sprout_undescribed (conversation_id) select id from sprout_conversation_rows;

analyze sprout_turn_rows;
